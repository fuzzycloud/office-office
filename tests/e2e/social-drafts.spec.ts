import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

// Planned controls: Unsaved post changes / Keep editing / Discard changes,
// Retry original save, and Save changes after a confirmed creation. These are
// regression expectations for the new controller, not claims about the baseline UI.
type Wire = {
	post: {
		id?: string;
		connectionId: string;
		content: string;
		scheduledAt?: string;
		status: string;
		revision?: number;
	};
	expectedRevision?: number;
};

async function ok(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(
		response.ok(),
		`${method} succeeds through real Office RPC`,
	).toBeTruthy();
	return response.json();
}
async function sample(office: Office) {
	const admin = await office.bootstrap(true);
	const workspace = await ok(office, "GetWorkspace", {}, admin.token);
	const channel = workspace.connections.find(
		(item: { demo?: boolean }) => item.demo,
	);
	expect(channel, "explicit RPC sample channel is available").toBeTruthy();
	return { admin, workspace, channel };
}
async function enter(page: Page, token: string, path: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(path);
}
function editorFor(page: Page) {
	return page
		.getByRole("dialog")
		.filter({ has: page.getByLabel("Post content", { exact: true }) });
}
async function compose(page: Page, channel: string, content: string) {
	await page.getByRole("button", { name: "Compose post", exact: true }).click();
	await expect(
		page.getByRole("dialog", { name: "Add post", exact: true }),
	).toBeVisible();
	const editor = editorFor(page);
	await editor.getByLabel("Channel", { exact: true }).selectOption(channel);
	await editor.getByLabel("Post content", { exact: true }).fill(content);
	await editor.getByLabel("Status", { exact: true }).selectOption("draft");
	return editor;
}

test("dirty new-post Close and Back preserve values and filters until explicit discard without a save", async ({
	office,
	page,
}) => {
	const { admin, workspace, channel } = await sample(office);
	await enter(page, admin.token, "/projects");
	await page.goto(`/social?status=draft&connectionId=${channel.id}`);
	const content =
		"Sample unsent social draft preserved until a discard choice.";
	const editor = await compose(page, channel.id, content);
	await editor
		.getByLabel("Scheduled time", { exact: true })
		.fill("2030-01-15T09:30");
	await editor.getByRole("button", { name: /^Close(?: dialog)?$/ }).click();
	const prompt = page.getByRole("dialog", {
		name: "Unsaved post changes",
		exact: true,
	});
	await expect(prompt).toBeVisible();
	await prompt
		.getByRole("button", { name: "Keep editing", exact: true })
		.click();
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		content,
	);
	await expect(editor.getByLabel("Channel", { exact: true })).toHaveValue(
		channel.id,
	);
	await expect(
		editor.getByLabel("Scheduled time", { exact: true }),
	).toHaveValue("2030-01-15T09:30");
	await expect(editor.getByLabel("Status", { exact: true })).toHaveValue(
		"draft",
	);
	await page.goBack();
	await expect(prompt).toBeVisible();
	await prompt
		.getByRole("button", { name: "Keep editing", exact: true })
		.click();
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		content,
	);
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get("status") === "draft" &&
			url.searchParams.get("connectionId") === channel.id,
	);
	await editor.getByRole("button", { name: /^Close(?: dialog)?$/ }).click();
	await expect(prompt).toBeVisible();
	await prompt
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	await expect(page).toHaveURL(
		(url) =>
			url.pathname === "/social" &&
			url.searchParams.get("status") === "draft" &&
			url.searchParams.get("connectionId") === channel.id,
	);
	const after = await ok(office, "GetWorkspace", {}, admin.token);
	expect(after.posts).toEqual(workspace.posts);
	expect(after.activity).toEqual(workspace.activity);
});

test("a pending actual post save freezes fields and dismissal and sends exactly one save", async ({
	office,
	page,
}) => {
	const { admin, channel } = await sample(office);
	await enter(page, admin.token, "/social");
	const content = "Sample pending post save with one real receipt.";
	const editor = await compose(page, channel.id, content);
	let release!: () => void;
	const delivery = new Promise<void>((resolve) => {
		release = resolve;
	});
	let observed!: () => void;
	const committed = new Promise<void>((resolve) => {
		observed = resolve;
	});
	let calls = 0;
	let receipt: { id: string; revision: number } | undefined;
	await page.route("**/office.v1.OfficeService/SavePost", async (route) => {
		calls++;
		expect(route.request().headers().authorization).toBe(
			`Bearer ${admin.token}`,
		);
		const response = await route.fetch();
		expect(response.ok()).toBeTruthy();
		receipt = (await response.json()).post;
		observed();
		await delivery;
		await route.fulfill({ response });
	});
	try {
		await editor.getByRole("button", { name: "Add post", exact: true }).click();
		await committed;
		for (const label of [
			"Post content",
			"Channel",
			"Scheduled time",
			"Status",
		]) {
			await expect(editor.getByLabel(label, { exact: true })).toBeDisabled();
		}
		await expect(
			editor.getByRole("button", { name: /^Close(?: dialog)?$/ }),
		).toBeDisabled();
		await expect(
			editor.getByRole("button", { name: "Add post", exact: true }),
		).toBeDisabled();
		await page.keyboard.press("Escape");
		await expect(editor).toBeVisible();
		await page.keyboard.press("Enter");
		expect(calls).toBe(1);
	} finally {
		release();
	}
	await expect(editor).toHaveCount(0);
	expect(calls).toBe(1);
	const saved = await ok(office, "GetWorkspace", {}, admin.token);
	const posts = saved.posts.filter(
		(post: { content: string }) => post.content === content,
	);
	expect(posts).toHaveLength(1);
	expect(posts[0]).toMatchObject({ id: receipt?.id, revision: 1 });
});

test("retrying a committed create uses frozen intent and preserves newer edits for the same post's next version", async ({
	office,
	page,
}) => {
	const { admin, channel } = await sample(office);
	const attempts: Wire[] = [];
	const receipts: Array<{ id: string; content: string; revision: number }> = [];
	await page.route("**/office.v1.OfficeService/SavePost", async (route) => {
		attempts.push(route.request().postDataJSON() as Wire);
		const response = await route.fetch();
		expect(
			response.ok(),
			"the actual server commits each tested save",
		).toBeTruthy();
		receipts.push((await response.json()).post);
		if (attempts.length === 1) {
			await route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample original post receipt delivery failed",
				},
			});
		} else {
			await route.fulfill({ response });
		}
	});
	await enter(page, admin.token, "/social");
	const original =
		"Sample original committed post before its receipt was lost.";
	const newer =
		"Sample newer local content kept while retrying the original save.";
	const editor = await compose(page, channel.id, original);
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor.getByRole("alert")).toContainText(
		"Sample original post receipt delivery failed",
	);
	await editor.getByLabel("Post content", { exact: true }).fill(newer);
	const retryResponse = page.waitForResponse(
		(response) => response.url().endsWith("/SavePost") && response.ok(),
	);
	await editor
		.getByRole("button", { name: "Retry original save", exact: true })
		.click();
	expect((await retryResponse).ok()).toBeTruthy();
	await expect(editor).toBeVisible();
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		newer,
	);
	await expect(
		editor.getByRole("button", { name: "Save changes", exact: true }),
	).toBeEnabled();
	expect(attempts).toHaveLength(2);
	expect(attempts[1]).toEqual(attempts[0]);
	expect(attempts[0]).toMatchObject({
		expectedRevision: 0,
		post: {
			id: receipts[0].id,
			content: original,
			connectionId: channel.id,
			status: "draft",
		},
	});
	expect(receipts[1]).toEqual(receipts[0]);
	let workspace = await ok(office, "GetWorkspace", {}, admin.token);
	expect(
		workspace.posts.filter(
			(post: { id: string }) => post.id === receipts[0].id,
		),
	).toEqual([expect.objectContaining({ content: original, revision: 1 })]);
	const updatedResponse = page.waitForResponse(
		(response) => response.url().endsWith("/SavePost") && response.ok(),
	);
	await editor
		.getByRole("button", { name: "Save changes", exact: true })
		.click();
	const updated = await updatedResponse;
	expect((await updated.json()).post).toMatchObject({
		id: receipts[0].id,
		content: newer,
		revision: 2,
	});
	await expect(editor).toHaveCount(0);
	expect(attempts).toHaveLength(3);
	expect(attempts[2]).toMatchObject({
		expectedRevision: 1,
		post: { id: receipts[0].id, content: newer },
	});
	workspace = await ok(office, "GetWorkspace", {}, admin.token);
	expect(
		workspace.posts.filter(
			(post: { id: string }) => post.id === receipts[0].id,
		),
	).toEqual([expect.objectContaining({ content: newer, revision: 2 })]);
	expect(
		workspace.posts.filter(
			(post: { content: string }) =>
				post.content === original || post.content === newer,
		),
	).toHaveLength(1);
});

test("a live Manager demotion discovered on reconnect keeps the dirty post visible but disables saving", async ({
	office,
	page,
}) => {
	const { admin, channel } = await sample(office);
	const created = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample social draft manager",
				email: "sample-social-draft-manager20@example.test",
				kind: "human",
				role: "manager",
				status: "active",
			},
			password: "sample-social-draft-manager20-password-123",
		},
		admin.token,
	);
	const session = await ok(
		office,
		"Login",
		{
			email: created.member.email,
			password: "sample-social-draft-manager20-password-123",
		},
		"",
	);
	const original: Wire = {
		post: {
			id: randomUUID(),
			connectionId: channel.id,
			content: "Sample existing Manager post before local edits.",
			status: "draft",
			revision: 0,
		},
		expectedRevision: 0,
	};
	const saved = (await ok(office, "SavePost", original, session.token)).post;
	await enter(page, session.token, "/social");
	await page
		.getByRole("article")
		.filter({ hasText: saved.content })
		.getByRole("button", { name: "Edit", exact: true })
		.click();
	const editor = editorFor(page);
	const draft = "Sample dirty Manager post kept after live Viewer demotion.";
	await editor.getByLabel("Post content", { exact: true }).fill(draft);
	let saves = 0;
	page.on("request", (request) => {
		if (request.url().endsWith("/SavePost")) saves++;
	});
	// Query-core 5.101.4 onlineManager listens to real online/offline events;
	// main.tsx disables focus refetch but leaves reconnect refetch enabled.
	await page.context().setOffline(true);
	try {
		await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
		const demoted = await ok(
			office,
			"SaveMember",
			{ member: { ...created.member, role: "viewer" } },
			admin.token,
		);
		expect(demoted.member.role).toBe("viewer");
		const workspaceRead = page.waitForResponse(
			(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
		);
		await page.context().setOffline(false);
		const refreshed = await workspaceRead;
		expect((await refreshed.json()).currentUser).toMatchObject({
			id: created.member.id,
			role: "viewer",
		});
		await expect(editor).toBeVisible();
		await expect(
			editor.getByLabel("Post content", { exact: true }),
		).toHaveValue(draft);
		await expect(
			editor.getByLabel("Post content", { exact: true }),
		).toBeDisabled();
		await expect(
			editor.getByRole("button", {
				name: /^(?:Add post|Save changes|Retry original save)$/,
				disabled: false,
			}),
		).toHaveCount(0);
		expect(saves).toBe(0);
		const denied = await office.rpc("SavePost", original, session.token);
		expect(denied.status()).toBe(403);
		const workspace = await ok(office, "GetWorkspace", {}, admin.token);
		expect(
			workspace.posts.find((post: { id: string }) => post.id === saved.id),
		).toMatchObject({
			id: saved.id,
			content: original.post.content,
			revision: 1,
		});
	} finally {
		await page.context().setOffline(false);
	}
});
