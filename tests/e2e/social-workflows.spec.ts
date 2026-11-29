import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

// Draft contract assumptions: URL keys are status/connectionId/sourceKind/sourceId;
// records open through named Open post/connection controls. The new-detail and
// URL-state expectations are planned UI features, not claims about current behavior.
// The lost-receipt case is a source-confirmed idempotency gap in current SavePost.

async function rpcJson(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(response.ok(), `${method} succeeds`).toBeTruthy();
	return response.json();
}

async function enterWorkspace(page: Page, token: string, url: string) {
	await page.addInitScript(
		(value: string) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(url);
}

test("Social URL filters and exact channel/post selection survive history and missing links recover", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspace = await rpcJson(office, "GetWorkspace", {}, token);
	const connection = workspace.connections[0];
	expect(
		connection,
		"sample bootstrap provides a real disconnected channel",
	).toBeTruthy();
	const queued = (
		await rpcJson(
			office,
			"SavePost",
			{
				post: {
					connectionId: connection.id,
					content: "Sample queued post for source selection",
					status: "queued",
					scheduledAt: "2026-10-21T02:15:00.000Z",
				},
			},
			token,
		)
	).post;
	const draft = (
		await rpcJson(
			office,
			"SavePost",
			{
				post: {
					connectionId: connection.id,
					content: "Sample draft excluded by queue filter",
					status: "draft",
				},
			},
			token,
		)
	).post;

	const query = new URLSearchParams({
		status: "queued",
		connectionId: connection.id,
		sourceKind: "post",
		sourceId: queued.id,
	});
	await enterWorkspace(page, token, `/social?${query}`);
	await expect(page).toHaveURL(/status=queued/);
	await expect(page).toHaveURL(new RegExp(`connectionId=${connection.id}`));
	await expect(
		page
			.getByRole("article", { name: "Post details", exact: true })
			.getByText(queued.content, { exact: true }),
	).toBeVisible();
	await expect(page.getByText(draft.content, { exact: true })).toHaveCount(0);

	// Planned native action name: selecting a channel uses sourceKind=connection.
	await page
		.getByRole("button", {
			name: `Open channel: ${connection.name}`,
			exact: true,
		})
		.click();
	await expect(page).toHaveURL(/sourceKind=connection/);
	await expect(page).toHaveURL(new RegExp(`sourceId=${connection.id}`));
	await expect(
		page.getByRole("article", { name: connection.name, exact: true }),
	).toBeVisible();

	await page.goBack();
	await expect(page).toHaveURL(/sourceKind=post/);
	await expect(page).toHaveURL(new RegExp(`sourceId=${queued.id}`));
	await page.reload();
	await expect(
		page
			.getByRole("article", { name: "Post details", exact: true })
			.getByText(queued.content, { exact: true }),
	).toBeVisible();
	await expect(page.getByText(draft.content, { exact: true })).toHaveCount(0);

	const missing = new URLSearchParams({
		status: "queued",
		connectionId: connection.id,
		sourceKind: "post",
		sourceId: "missing-sample-post-id",
	});
	await page.goto(`/social?${missing}`);
	await expect(
		page.getByRole("heading", { name: "Post unavailable", exact: true }),
	).toBeVisible();
	await expect(page).toHaveURL(/status=queued/);
	await expect(page).toHaveURL(new RegExp(`connectionId=${connection.id}`));
	await expect(page).toHaveURL(/sourceId=missing-sample-post-id/);
});

test.describe("social scheduling in workspace timezone", () => {
	test.use({ timezoneId: "UTC", locale: "en-US" });

	test("queue and editor use the workspace timezone and persist the edited instant", async ({
		office,
		page,
	}) => {
		const { token, user } = await office.bootstrap(true);
		const workspace = await rpcJson(office, "GetWorkspace", {}, token);
		const connection = workspace.connections[0];
		const savedSettings = await office.rpc(
			"SaveSettings",
			{
				settings: { ...workspace.settings, timezone: "Asia/Kolkata" },
			},
			token,
		);
		expect(savedSettings.ok()).toBeTruthy();
		const storedInstant = "2026-10-20T20:45:37.123Z";
		const post = (
			await rpcJson(
				office,
				"SavePost",
				{
					post: {
						connectionId: connection.id,
						content: "Sample timezone verification post",
						status: "queued",
						scheduledAt: storedInstant,
					},
				},
				token,
			)
		).post;
		await enterWorkspace(page, token, "/social");
		const item = page
			.locator(".social-post-row")
			.filter({ hasText: post.content });
		await item.getByRole("button", { name: "Edit", exact: true }).click();
		const editor = page.getByRole("dialog", { name: "Edit post", exact: true });
		await expect(
			editor.getByLabel("Scheduled time", { exact: true }),
		).toHaveValue("2026-10-21T02:15");
		await editor
			.getByLabel("Scheduled time", { exact: true })
			.fill("2026-10-21T03:00");
		await editor
			.getByRole("button", { name: "Save changes", exact: true })
			.click();
		await expect(editor).toHaveCount(0);
		const after = await rpcJson(office, "GetWorkspace", {}, token);
		expect(
			after.posts.find((item: { id: string }) => item.id === post.id),
		).toMatchObject({
			scheduledAt: "2026-10-20T21:30:00.000Z",
		});
		await expect(item).toContainText(/Oct 21, 2026.*3:00.?AM/);
		await expect(item).toContainText("Asia/Kolkata");
		await expect(item).toContainText(user.name);
	});
});

test("post create retry after a committed but lost response does not duplicate the draft", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspace = await rpcJson(office, "GetWorkspace", {}, token);
	const connection = workspace.connections[0];
	const content = "Sample post preserved after a lost receipt";
	const attempts: Array<Record<string, unknown>> = [];
	await page.route("**/rpc/office.v1.OfficeService/SavePost", async (route) => {
		attempts.push(route.request().postDataJSON().post);
		if (attempts.length === 1) {
			const committed = await route.fetch();
			expect(
				committed.ok(),
				"the first write reaches the real server",
			).toBeTruthy();
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({ code: "unavailable", message: "receipt lost" }),
			});
			return;
		}
		await route.continue();
	});
	await enterWorkspace(page, token, "/social");
	await page.getByRole("button", { name: "Compose post", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Add post", exact: true });
	await editor
		.getByLabel("Channel", { exact: true })
		.selectOption(connection.id);
	await editor.getByLabel("Post content", { exact: true }).fill(content);
	await editor.getByLabel("Status", { exact: true }).selectOption("draft");
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor.getByRole("alert")).toBeVisible();
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		content,
	);
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor).toHaveCount(0);
	expect(attempts).toHaveLength(2);
	for (const attempt of attempts) {
		expect(attempt).toMatchObject({
			connectionId: connection.id,
			content,
			status: "draft",
		});
	}
	const after = await rpcJson(office, "GetWorkspace", {}, token);
	const saved = after.posts.filter(
		(item: { content: string }) => item.content === content,
	);
	expect(saved).toHaveLength(1);
});

test("sample queue detail and editor remain readable at 390px without claiming publication", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspace = await rpcJson(office, "GetWorkspace", {}, token);
	const post = workspace.posts[0];
	const connection = workspace.connections.find(
		(item: { id: string }) => item.id === post.connectionId,
	);
	expect(connection).toBeTruthy();
	await page.setViewportSize({ width: 390, height: 844 });
	await enterWorkspace(page, token, "/social");
	await expect(
		page.getByText("Demo channel", { exact: true }).first(),
	).toBeVisible();
	await expect(page.getByText(/disconnected/i).first()).toBeVisible();
	await expect(page.getByText(/never published|planning only/i)).toBeVisible();
	await expect(
		page.getByRole("button", {
			name: `Open post: ${post.content}`,
			exact: true,
		}),
	).toBeVisible();
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		)
		.toBe(true);
	await page
		.getByRole("button", { name: `Open post: ${post.content}`, exact: true })
		.click();
	const detail = page.getByRole("article", {
		name: "Post details",
		exact: true,
	});
	await expect(detail).toBeVisible();
	await detail.getByRole("button", { name: "Edit", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Edit post", exact: true });
	await expect(editor.getByLabel("Channel", { exact: true })).toHaveValue(
		connection.id,
	);
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		post.content,
	);
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		)
		.toBe(true);
	await expect(
		page.getByText(/(?:post|publication) (?:published|sent) successfully/i),
	).toHaveCount(0);
});
