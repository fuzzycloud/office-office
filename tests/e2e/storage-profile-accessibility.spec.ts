import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Locator } from "@playwright/test";
import { expect } from "./fixtures";
import { storageTest as test } from "./storage-fixtures";

const png = readFileSync(
	resolve(__dirname, "../visual/assets/sample-gallery.png"),
);

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

async function touchTarget(control: Locator) {
	await expect(control).toBeVisible();
	const bounds = await control.boundingBox();
	if (!bounds) throw new Error("Visible control has no layout bounds");
	expect(bounds.width, "Gallery target width").toBeGreaterThanOrEqual(44);
	expect(bounds.height, "Gallery target height").toBeGreaterThanOrEqual(44);
}

async function tabUntil(
	page: import("@playwright/test").Page,
	target: import("@playwright/test").Locator,
	maxTabs = 24,
) {
	for (let index = 0; index < maxTabs; index += 1) {
		await page.keyboard.press("Tab");
		if (await target.evaluate((element) => element === document.activeElement))
			return;
	}
	const active = await page.evaluate(() => {
		const element = document.activeElement;
		return element
			? `${element.tagName.toLowerCase()}${element.getAttribute("aria-label") ? `[${element.getAttribute("aria-label")}]` : ""}`
			: "none";
	});
	throw new Error(
		`Keyboard traversal did not reach the target; active=${active}`,
	);
}

test("real stored image can be selected into the profile gallery by keyboard and survives restart", async ({
	office,
	page,
	s3,
}) => {
	const { token, user } = await office.bootstrap(false);
	const projectResponse = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample gallery source project", status: "planning" } },
		token,
	);
	expect(projectResponse.ok()).toBeTruthy();
	const { project } = await projectResponse.json();

	const sourceName = "Sample keyboard gallery source.png";
	const sourceBytes = png;
	const sourceResponse = await page.request.post(
		`${office.url}/api/files?module=projects&record_id=${encodeURIComponent(project.id)}&name=${encodeURIComponent(sourceName)}`,
		{
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "image/png",
			},
			data: sourceBytes,
		},
	);
	expect(sourceResponse.status()).toBe(201);
	const sourceRecord = (await sourceResponse.json()).file;
	expect(sourceRecord).toMatchObject({
		name: sourceName,
		module: "projects",
		recordId: project.id,
		contentType: "image/png",
		sha256: createHash("sha256").update(sourceBytes).digest("hex"),
		revision: 1,
	});
	const sourceObject = s3.objects.get(
		`${s3.environment.OFFICE_FILES_PREFIX}/${sourceRecord.id}`,
	);
	expect(sourceObject?.bytes).toEqual(sourceBytes);
	expect(
		s3.requests.some((entry) => entry.method === "PUT" && entry.status === 200),
	).toBe(true);

	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/settings");
	expect(
		await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
	).toBe(true);
	await expect(
		page.getByLabel("Upload profile picture", { exact: true }),
	).toBeVisible();
	const choose = page.getByRole("button", {
		name: "Choose existing picture",
		exact: true,
	});
	await touchTarget(choose);
	await page.getByLabel("Upload profile picture", { exact: true }).focus();
	await tabUntil(page, choose);
	await expect(choose).toBeFocused();
	await choose.press("Enter");
	const gallery = page.getByRole("region", {
		name: "Profile picture gallery",
		exact: true,
	});
	const search = gallery.getByRole("searchbox", {
		name: "Search profile images",
		exact: true,
	});
	await tabUntil(page, search);
	await search.pressSequentially("keyboard gallery source");
	const useSource = gallery.getByRole("button", {
		name: `Use ${sourceName}`,
		exact: true,
	});
	await expect(useSource).toBeVisible();
	await touchTarget(useSource);
	await tabUntil(page, useSource);
	await expect(useSource).toBeFocused();
	const hasVisibleFocusIndicator = await useSource.evaluate((element) => {
		const style = getComputedStyle(element);
		return (
			(style.outlineStyle !== "none" &&
				Number.parseFloat(style.outlineWidth) >= 1) ||
			style.boxShadow !== "none"
		);
	});
	expect(hasVisibleFocusIndicator).toBe(true);
	await useSource.press("Enter");
	await expect(
		page.getByText("Profile picture saved.", { exact: true }),
	).toBeVisible();

	const afterSelection = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	const avatarId = afterSelection.currentUser.avatarFileId;
	expect(avatarId).toBeTruthy();
	expect(avatarId).not.toBe(sourceRecord.id);
	const files = await (
		await office.rpc(
			"ListFiles",
			{ module: "profile", recordId: user.id },
			token,
		)
	).json();
	const avatar = files.files.find(
		(file: { id: string }) => file.id === avatarId,
	);
	expect(avatar).toMatchObject({
		id: avatarId,
		module: "profile",
		recordId: user.id,
		contentType: "image/png",
		revision: 1,
	});
	const avatarObject = s3.objects.get(
		`${s3.environment.OFFICE_FILES_PREFIX}/${avatarId}`,
	);
	expect(avatarObject?.contentType).toBe("image/png");
	expect(
		avatarObject &&
			createHash("sha256").update(avatarObject.bytes).digest("hex"),
	).toBe(avatar.sha256);
	expect(
		s3.requests.filter((entry) => entry.method === "GET").length,
	).toBeGreaterThan(0);
	expect(s3.requests.filter((entry) => entry.method === "PUT").length).toBe(2);

	await office.restart();
	await page.reload();
	const avatarImage = page
		.getByRole("region", { name: "Your profile", exact: true })
		.getByRole("img", {
			name: "E2E Admin avatar",
			exact: true,
		});
	await expect
		.poll(() =>
			avatarImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
		)
		.toBeGreaterThan(0);
	const restartedWorkspace = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	expect(restartedWorkspace.currentUser.avatarFileId).toBe(avatarId);
	const persisted = await (
		await office.rpc(
			"ListFiles",
			{ module: "profile", recordId: user.id },
			token,
		)
	).json();
	expect(
		persisted.files.some((file: { id: string }) => file.id === avatarId),
	).toBe(true);
	expect(
		s3.requests.filter((entry) => entry.method === "GET").length,
	).toBeGreaterThan(1);

	const deleteResponse = await office.rpc(
		"DeleteFile",
		{ id: avatarId, expectedRevision: avatar.revision },
		token,
	);
	expect(deleteResponse.ok()).toBeTruthy();
	expect((await deleteResponse.json()).file).toMatchObject({
		id: avatarId,
		deleted: true,
		revision: avatar.revision + 1,
	});
	const clearedWorkspace = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	expect(clearedWorkspace.currentUser.avatarFileId || "").toBe("");
	const activeFiles = await (
		await office.rpc(
			"ListFiles",
			{ module: "profile", recordId: user.id },
			token,
		)
	).json();
	expect(
		(activeFiles.files ?? []).some(
			(file: { id: string }) => file.id === avatarId,
		),
	).toBe(false);
	const contentAfterDelete = await page.request.get(
		`${office.url}/api/files/${encodeURIComponent(avatarId)}/content`,
		{ headers: { Authorization: `Bearer ${token}` } },
	);
	expect(contentAfterDelete.status()).toBe(404);
	expect(
		s3.objects.has(`${s3.environment.OFFICE_FILES_PREFIX}/${avatarId}`),
	).toBe(true);
	expect(s3.requests.some((entry) => entry.method === "DELETE")).toBe(false);
});
