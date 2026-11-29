import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

const png = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=",
	"base64",
);

async function signIn(page: Page, token: string, path = "/files") {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(path);
}

// Only private file metadata/bytes are fixtures: office, user and linked project are real RPC records.
// CI has no external S3, matching gallery.spec.ts's authenticated storage-transport boundary.
async function sampleStorage(office: Office, page: Page) {
	const { token, user } = await office.bootstrap(false);
	const projectResponse = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample file workflow project", status: "active" } },
		token,
	);
	expect(projectResponse.ok()).toBeTruthy();
	const project = (await projectResponse.json()).project;
	const file = {
		id: "5b15b208-a811-4bd7-b1b7-b756e4a42001",
		name: "Sample launch evidence.png",
		module: "projects",
		recordId: project.id,
		contentType: "image/png",
		sizeBytes: String(png.byteLength),
		uploadedBy: user.id,
		createdAt: "2026-10-01T12:00:00Z",
		revision: 1,
	};
	const files = [
		file,
		{
			...file,
			id: "5b15b208-a811-4bd7-b1b7-b756e4a42002",
			name: "Sample other diagram.png",
		},
		{
			...file,
			id: "5b15b208-a811-4bd7-b1b7-b756e4a42003",
			name: "Sample report cover.png",
			module: "reports",
			recordId: "",
		},
	];
	await page.route("**/office.v1.OfficeService/ListFiles", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		const request = route.request().postDataJSON();
		await route.fulfill({
			json: {
				storageConfigured: true,
				files: files.filter(
					(item) =>
						(!request.module || item.module === request.module) &&
						(!request.recordId || item.recordId === request.recordId),
				),
			},
		});
	});
	await page.route("**/api/files/*/preview?*", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		const id = new URL(route.request().url()).pathname.split("/").at(-2);
		expect(files.some((item) => item.id === id)).toBe(true);
		await route.fulfill({ status: 200, contentType: "image/png", body: png });
	});
	return { token, project, file, files };
}

async function expectSearch(page: Page, expected: Record<string, string>) {
	await expect
		.poll(() => {
			const params = new URL(page.url()).searchParams;
			return Object.fromEntries(
				Object.keys(expected).map((key) => [key, params.get(key) ?? ""]),
			);
		})
		.toEqual(expected);
}

test("an initial file read failure stays an error until a successful refresh", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await page.route(
		"**/office.v1.OfficeService/ListFiles",
		(route) =>
			route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({
					code: "unavailable",
					message: "Sample temporary file read failure",
				}),
			}),
		{ times: 1 },
	);
	await signIn(page, token);
	await expect(page.getByRole("alert")).toContainText(
		"Sample temporary file read failure",
	);
	await expect(page.getByRole("heading", { name: /^No files/ })).toHaveCount(0);
	const refreshed = page.waitForResponse(
		"**/office.v1.OfficeService/ListFiles",
	);
	await page
		.getByRole("button", { name: "Refresh files", exact: true })
		.click();
	expect((await refreshed).ok()).toBeTruthy();
	await expect(page.getByRole("alert")).toHaveCount(0);
	await expect(
		page.getByRole("heading", { name: "No files here yet", exact: true }),
	).toBeVisible();
	await expect(
		page.getByText(/File storage is not configured yet/),
	).toBeVisible();
});

test("gallery filters and exact file selection survive reload and browser history", async ({
	office,
	page,
}) => {
	const { token, project, file } = await sampleStorage(office, page);
	await signIn(page, token);
	await page.getByRole("tab", { name: "Gallery", exact: true }).click();
	await expectSearch(page, { view: "gallery" });
	await page
		.getByRole("searchbox", { name: "Search images", exact: true })
		.fill("launch");
	await page
		.getByRole("combobox", { name: "Category", exact: true })
		.selectOption("projects");
	await page
		.getByRole("combobox", { name: "Project", exact: true })
		.selectOption(project.id);
	await expectSearch(page, {
		view: "gallery",
		q: "launch",
		category: "projects",
		projectId: project.id,
	});
	await expect(
		page.getByRole("button", {
			name: "Preview Sample other diagram.png",
			exact: true,
		}),
	).toHaveCount(0);
	const opener = page.getByRole("button", {
		name: `Preview ${file.name}`,
		exact: true,
	});
	await opener.click();
	const preview = page.getByRole("dialog", { name: file.name, exact: true });
	await expect(preview).toBeVisible();
	await expectSearch(page, {
		view: "gallery",
		q: "launch",
		category: "projects",
		projectId: project.id,
		sourceKind: "file",
		sourceId: file.id,
		revision: "1",
	});
	await page.reload();
	await expect(preview).toBeVisible();
	await expect(
		preview.getByRole("img", { name: file.name, exact: true }),
	).toBeVisible();
	await preview.getByRole("button", { name: "Close", exact: true }).click();
	await expectSearch(page, {
		view: "gallery",
		q: "launch",
		category: "projects",
		projectId: project.id,
		sourceKind: "",
		sourceId: "",
		revision: "",
	});
	await expect(opener).toBeFocused();
	await page.goBack();
	await expect(preview).toBeVisible();
	await page.goForward();
	await expect(preview).not.toBeVisible();
	await expect(
		page.getByRole("searchbox", { name: "Search images", exact: true }),
	).toHaveValue("launch");
	await page.getByRole("tab", { name: "Files", exact: true }).click();
	await expectSearch(page, {
		q: "launch",
		category: "projects",
		projectId: project.id,
	});
	expect(new URL(page.url()).searchParams.get("view")).not.toBe("gallery");
	await page.reload();
	await expect(
		page.getByRole("tab", { name: "Files", exact: true }),
	).toHaveAttribute("aria-selected", "true");
});

test("a missing file link recovers without selecting a different image or clearing gallery filters", async ({
	office,
	page,
}) => {
	const { token, project, file } = await sampleStorage(office, page);
	const query = new URLSearchParams({
		view: "gallery",
		q: "launch",
		category: "projects",
		projectId: project.id,
		sourceKind: "file",
		sourceId: "missing-sample-file",
		revision: "1",
	});
	await signIn(page, token, `/files?${query}`);
	await expect(page.getByRole("alert")).toContainText(
		/file.*(unavailable|not found)/i,
	);
	await expect(
		page.getByRole("dialog", { name: file.name, exact: true }),
	).not.toBeVisible();
	await page
		.getByRole("button", { name: "Clear file link", exact: true })
		.click();
	await expectSearch(page, {
		view: "gallery",
		q: "launch",
		category: "projects",
		projectId: project.id,
		sourceKind: "",
		sourceId: "",
		revision: "",
	});
	await expect(
		page.getByRole("searchbox", { name: "Search images", exact: true }),
	).toHaveValue("launch");
	await expect(
		page.getByRole("button", { name: `Preview ${file.name}`, exact: true }),
	).toBeVisible();
});

test("a Viewer can delete their own profile image prepared by an administrator", async ({
	office,
	page,
}) => {
	const { token: admin, user } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample profile image owner",
				email: "sample-profile-owner19@example.test",
				kind: "human",
				role: "viewer",
				status: "active",
			},
			password: "sample-profile-owner19-password-123",
		},
		admin,
	);
	expect(created.ok()).toBeTruthy();
	const { member } = await created.json();
	const login = await office.rpc("Login", {
		email: "sample-profile-owner19@example.test",
		password: "sample-profile-owner19-password-123",
	});
	expect(login.ok()).toBeTruthy();
	const { token } = (await login.json()) as { token: string };
	const workspaceResponse = await office.rpc("GetWorkspace", {}, token);
	expect(workspaceResponse.ok()).toBeTruthy();
	const workspace = await workspaceResponse.json();
	expect(workspace.currentUser.id).toBe(member.id);
	expect(workspace.currentUser.role).toBe("viewer");
	const file = {
		id: "5b15b208-a811-4bd7-b1b7-b756e4a42110",
		name: "Sample administrator-prepared owner picture.png",
		module: "profile",
		recordId: member.id,
		uploadedBy: user.id,
		contentType: "image/png",
		sizeBytes: String(png.byteLength),
		createdAt: "2026-10-01T12:00:00Z",
		revision: 3,
		deleted: false,
	};
	let deleted = false;
	await page.route("**/office.v1.OfficeService/ListFiles", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		const request = route.request().postDataJSON();
		await route.fulfill({
			json: {
				storageConfigured: true,
				files:
					!deleted && (!request.module || request.module === "profile")
						? [file]
						: [],
			},
		});
	});
	await page.route("**/api/files/*/preview?*", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		await route.fulfill({ status: 200, contentType: "image/png", body: png });
	});
	let deleteCalls = 0;
	await page.route("**/office.v1.OfficeService/DeleteFile", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		expect(route.request().postDataJSON()).toEqual({
			id: file.id,
			expectedRevision: 3,
		});
		deleteCalls++;
		deleted = true;
		await route.fulfill({
			json: { file: { ...file, revision: 4, deleted: true } },
		});
	});
	await signIn(page, token, "/files?category=profile");
	await page
		.getByRole("button", { name: `Open file: ${file.name}`, exact: true })
		.click();
	const details = page.getByRole("dialog", { name: file.name, exact: true });
	await expect(details).toBeVisible();
	await details.getByRole("button", { name: "Delete", exact: true }).click();
	await expect(
		details.getByRole("region", { name: "Confirm file deletion", exact: true }),
	).toContainText("Revision 3");
	const confirmed = page.waitForResponse(
		"**/office.v1.OfficeService/DeleteFile",
	);
	await details
		.getByRole("button", { name: "Confirm delete", exact: true })
		.click();
	const response = await confirmed;
	expect(response.ok()).toBeTruthy();
	expect((await response.json()).file).toMatchObject({
		id: file.id,
		revision: 4,
		deleted: true,
	});
	await expect(
		page
			.getByRole("status")
			.filter({ hasText: "File deleted from the office" }),
	).toBeVisible();
	await expect(details).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: `Open file: ${file.name}`, exact: true }),
	).toHaveCount(0);
	expect(deleteCalls).toBe(1);
});

test("refreshing files removes remotely deleted selected-file actions", async ({
	office,
	page,
}) => {
	const { token, file } = await sampleStorage(office, page);
	const current = { ...file, deleted: false };
	await page.route("**/office.v1.OfficeService/ListFiles", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		const request = route.request().postDataJSON();
		await route.fulfill({
			json: {
				storageConfigured: true,
				files:
					!current.deleted &&
					(!request.module || current.module === request.module)
						? [current]
						: [],
			},
		});
	});
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, token);
	const sourceRead = page.waitForResponse(
		(response) =>
			response.url().endsWith("/ListFiles") &&
			!response.request().postDataJSON().module,
	);
	await page
		.getByRole("button", { name: `Open file: ${file.name}`, exact: true })
		.click();
	expect((await sourceRead).ok()).toBeTruthy();
	const details = page.getByRole("dialog", { name: file.name, exact: true });
	await expect(details).toBeVisible();
	await expect(
		details.getByRole("button", { name: "Download", exact: true }),
	).toBeVisible();
	await expect(
		details.getByRole("button", { name: "Delete", exact: true }),
	).toBeVisible();
	// Explicit storage metadata fixture changes remotely; no Office auth or workspace response is mocked.
	current.deleted = true;
	current.revision = 2;
	await page
		.getByRole("button", { name: "Refresh files", exact: true })
		.click();
	await expect(
		page.getByText("File unavailable", { exact: true }),
	).toBeVisible();
	await expect(details).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Download", exact: true }),
	).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Delete", exact: true }),
	).toHaveCount(0);
	await expectSearch(page, {
		sourceKind: "file",
		sourceId: file.id,
		revision: "1",
	});
});

test("a denied upload flag keeps exact file details visible and recoverable on mobile", async ({
	office,
	page,
}) => {
	const { token, file } = await sampleStorage(office, page);
	await page.setViewportSize({ width: 390, height: 844 });
	// Profile pictures are managed through Settings/Team, never this upload flow.
	// The selected readable project file remains valid independently of this filter.
	const query = new URLSearchParams({
		category: "profile",
		sourceKind: "file",
		sourceId: file.id,
		revision: "1",
		upload: "file",
	});
	await signIn(page, token, `/files?${query}`);
	const detail = page.getByRole("dialog", { name: file.name, exact: true });
	await expect(detail).toBeVisible();
	await expect(detail).toHaveAttribute("aria-modal", "true");
	await expect(
		detail.getByRole("img", { name: file.name, exact: true }),
	).toBeVisible();
	await expect(
		page.getByRole("dialog", { name: "Upload file", exact: true }),
	).toHaveCount(0);
	await expectSearch(page, {
		category: "profile",
		sourceKind: "file",
		sourceId: file.id,
		revision: "1",
		upload: "file",
	});
	// Recovery must be usable inside the mobile modal, rather than an inert sibling.
	await detail
		.getByRole("button", { name: "Close upload", exact: true })
		.click();
	await expectSearch(page, {
		category: "profile",
		sourceKind: "file",
		sourceId: file.id,
		revision: "1",
		upload: "",
	});
	await expect(detail).toBeVisible();
	await expect(
		detail.getByRole("img", { name: file.name, exact: true }),
	).toBeVisible();
	await expect(page.locator("dialog:modal")).toHaveCount(1);
	await expect
		.poll(() =>
			page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
		)
		.toBe(true);
});

test("an attachment upload keeps its selected bytes and project after a storage failure and retries once", async ({
	office,
	page,
}) => {
	const { token, project, file, files } = await sampleStorage(office, page);
	const name = "Sample retry attachment.png";
	const uploaded = {
		...file,
		id: "5b15b208-a811-4bd7-b1b7-b756e4a42201",
		name,
	};
	const attempts: {
		module: string | null;
		recordId: string | null;
		name: string | null;
		bytes: string;
	}[] = [];
	let stored = 0;
	// Explicit sample storage transport: only the successful retry creates sample metadata.
	await page.route("**/api/files?*", async (route) => {
		const request = route.request();
		expect(request.method()).toBe("POST");
		expect(request.headers().authorization).toBe(`Bearer ${token}`);
		expect(request.headers()["x-office-csrf"]).toBe("1");
		expect(request.headers()["content-type"]).toBe("image/png");
		const params = new URL(request.url()).searchParams;
		attempts.push({
			module: params.get("module"),
			recordId: params.get("record_id"),
			name: params.get("name"),
			bytes: request.postDataBuffer()?.toString("base64") ?? "",
		});
		if (attempts.length === 1) {
			await route.fulfill({
				status: 503,
				contentType: "text/plain",
				body: "Sample private storage temporarily unavailable",
			});
			return;
		}
		stored++;
		files.push(uploaded);
		await route.fulfill({ json: { file: uploaded } });
	});
	await signIn(page, token, `/files?category=projects&projectId=${project.id}`);
	await page.getByRole("button", { name: "Upload files", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Upload file", exact: true });
	const input = dialog.getByLabel("Upload to this project", { exact: true });
	await input.setInputFiles({ name, mimeType: "image/png", buffer: png });
	await dialog
		.getByRole("button", { name: "Upload file", exact: true })
		.click();
	await expect(dialog.getByRole("alert")).toContainText(
		"Sample private storage temporarily unavailable",
	);
	await expect(dialog.getByRole("alert")).toContainText(
		"Your selected file is kept",
	);
	await expect(input).toHaveValue(/Sample retry attachment\.png$/);
	expect(attempts).toHaveLength(1);
	expect(stored).toBe(0);
	await expect(
		page.getByRole("button", { name: `Open file: ${name}`, exact: true }),
	).toHaveCount(0);
	await expect(page.getByText("File uploaded.", { exact: true })).toHaveCount(
		0,
	);
	await dialog
		.getByRole("button", { name: "Upload file", exact: true })
		.click();
	await expect(dialog).toHaveCount(0);
	await expect(page.getByText("File uploaded.", { exact: true })).toBeVisible();
	await expect(
		page.getByRole("button", { name: `Open file: ${name}`, exact: true }),
	).toHaveCount(1);
	expect(attempts).toEqual(
		[0, 1].map(() => ({
			module: "projects",
			recordId: project.id,
			name,
			bytes: png.toString("base64"),
		})),
	);
	expect(stored).toBe(1);
	expect(files.filter((item) => item.id === uploaded.id)).toHaveLength(1);
	await expectSearch(page, {
		category: "projects",
		projectId: project.id,
		upload: "",
	});
});

test("oversize attachments never reach storage and a denied download preserves selected file details", async ({
	office,
	page,
}) => {
	const { token, project, file } = await sampleStorage(office, page);
	let uploadCalls = 0;
	await page.route("**/api/files?*", async (route) => {
		uploadCalls++;
		await route.fulfill({
			status: 500,
			body: "Oversize attachment must not reach sample storage",
		});
	});
	let downloadCalls = 0;
	await page.route(`**/api/files/${file.id}/content`, async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		downloadCalls++;
		await route.fulfill({
			status: 403,
			contentType: "text/plain",
			body: "Sample storage denies this download; ask an administrator for access",
		});
	});
	await signIn(page, token, `/files?category=projects&projectId=${project.id}`);
	await page.getByRole("button", { name: "Upload files", exact: true }).click();
	const upload = page.getByRole("dialog", { name: "Upload file", exact: true });
	const input = upload.getByLabel("Upload to this project", { exact: true });
	await input.setInputFiles({
		name: "Sample oversized attachment.bin",
		mimeType: "application/octet-stream",
		buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
	});
	await upload
		.getByRole("button", { name: "Upload file", exact: true })
		.click();
	await expect(upload.getByRole("alert")).toContainText(
		"Attachments must be 10 MiB or smaller",
	);
	await expect(input).toHaveValue(/Sample oversized attachment\.bin$/);
	expect(uploadCalls).toBe(0);
	await upload.getByRole("button", { name: "Cancel", exact: true }).click();
	await page
		.getByRole("button", { name: `Open file: ${file.name}`, exact: true })
		.click();
	const details = page.getByRole("dialog", { name: file.name, exact: true });
	await details.getByRole("button", { name: "Download", exact: true }).click();
	await expect(details.getByRole("alert")).toContainText(
		"File request failed (403)",
	);
	await expect(details.getByRole("alert")).toContainText(
		"ask an administrator for access",
	);
	await expect(details).toBeVisible();
	await expect(
		details.getByRole("img", { name: file.name, exact: true }),
	).toBeVisible();
	await expect(
		details.getByRole("button", { name: "Download", exact: true }),
	).toBeEnabled();
	await expectSearch(page, {
		category: "projects",
		projectId: project.id,
		sourceKind: "file",
		sourceId: file.id,
		revision: "1",
	});
	expect(downloadCalls).toBe(1);
	expect(uploadCalls).toBe(0);
});
