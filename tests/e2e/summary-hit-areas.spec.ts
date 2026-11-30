import type { Locator, Page } from "@playwright/test";
import type { Report, Workspace } from "../../apps/web/src/api";
import { expect, type Office, test } from "./fixtures";

async function samples(office: Office, page: Page) {
	const { token } = await office.bootstrap(true);
	const response = await office.rpc("GetWorkspace", {}, token);
	expect(response.ok()).toBeTruthy();
	const workspace = (await response.json()) as Workspace;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	return { token, workspace };
}

/** Pseudo-elements hit-test as their originating button, outside its layout box. */
async function clickSummaryMetadata(
	page: Page,
	button: Locator,
	metadata: Locator,
) {
	await expect(button).toBeEnabled();
	await expect(metadata).toBeVisible();
	await metadata.scrollIntoViewIfNeeded();
	const metadataBounds = await metadata.boundingBox();
	const buttonBounds = await button.boundingBox();
	if (!metadataBounds || !buttonBounds)
		throw new Error("Summary and metadata must have real layout bounds");
	const point = {
		x: metadataBounds.x + metadataBounds.width / 2,
		y: metadataBounds.y + metadataBounds.height / 2,
	};
	const outsideButton =
		point.x < buttonBounds.x ||
		point.x > buttonBounds.x + buttonBounds.width ||
		point.y < buttonBounds.y ||
		point.y > buttonBounds.y + buttonBounds.height;
	expect(
		outsideButton,
		"The metadata point must be outside the native title button's bounds",
	).toBe(true);
	expect(
		await button.evaluate(
			(node, position) =>
				document.elementFromPoint(position.x, position.y) === node,
			point,
		),
		"The stretched title action owns the metadata hit point",
	).toBe(true);
	// Metadata.click() would reject the intentional button/pseudo-element overlay.
	await page.mouse.click(point.x, point.y);
}

async function selectedSource(page: Page, kind: string, id: string) {
	await expect
		.poll(() => {
			const search = new URL(page.url()).searchParams;
			return { kind: search.get("sourceKind"), id: search.get("sourceId") };
		})
		.toEqual({ kind, id });
}

test("task metadata opens its exact sample task without covering adjacent edit and move controls", async ({
	office,
	page,
}) => {
	const { workspace } = await samples(office, page);
	const task = workspace.tasks.find(
		(item) => item.title === "Sample task — plan launch",
	);
	if (!task) throw new Error("Real sample task is missing");
	await page.goto(
		`/projects?projectId=${task.projectId}&boardId=${task.boardId}&view=list`,
	);
	const open = page.getByRole("button", {
		name: `Open task: ${task.title}`,
		exact: true,
	});
	const summary = page.locator(".task-main").filter({ has: open });
	await clickSummaryMetadata(
		page,
		open,
		summary.locator(".task-comment-count"),
	);
	await selectedSource(page, "task", task.id);
	const detail = page.getByRole("dialog", { name: task.title, exact: true });
	await expect(detail).toBeVisible();
	await detail
		.locator("header")
		.getByRole("button", { name: "Close task details", exact: true })
		.click();
	await expect(detail).toHaveCount(0);
	const edit = page.getByRole("button", {
		name: `Edit task: ${task.title}`,
		exact: true,
	});
	await edit.click();
	const editor = page.getByRole("dialog", { name: "Edit task", exact: true });
	await expect(editor.getByLabel("Task title", { exact: true })).toHaveValue(
		task.title,
	);
	await editor.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(editor).toHaveCount(0);
	const move = page.getByLabel(`Move ${task.title} to column`, { exact: true });
	await move.click();
	// Native pickers temporarily own focus outside the page on some platforms.
	await page.keyboard.press("Escape");
	await expect(move).toBeFocused();
	await expect(move).toHaveValue(task.column);
	await expect(detail).toHaveCount(0);
});

test("report metadata opens the exact real sample report", async ({
	office,
	page,
}) => {
	const { token } = await samples(office, page);
	const listed = await office.rpc("ListReports", {}, token);
	expect(listed.ok()).toBeTruthy();
	const report = ((await listed.json()).reports as Report[])[0];
	if (!report) throw new Error("Real sample report is missing");
	const focused = await office.rpc("GetReport", { id: report.id }, token);
	expect(focused.ok()).toBeTruthy();
	expect((await focused.json()).report).toMatchObject({
		id: report.id,
		title: report.title,
		revision: report.revision,
	});
	await page.goto("/reports");
	const open = page.getByRole("button", {
		name: `Open report: ${report.title}`,
		exact: true,
	});
	const summary = page.locator(".report-list-item").filter({ has: open });
	await clickSummaryMetadata(page, open, summary.locator(".reports-metadata"));
	await selectedSource(page, "report", report.id);
	await expect(
		page
			.locator(".report-reader-header")
			.getByRole("heading", { name: report.title, exact: true }),
	).toBeVisible();
});

test("customer contact metadata opens the exact real sample customer", async ({
	office,
	page,
}) => {
	const { workspace } = await samples(office, page);
	const customer = workspace.customers.find(
		(item) => item.company && item.name !== item.company,
	);
	if (!customer)
		throw new Error(
			"Sample customer must have distinct company and contact labels",
		);
	await page.goto("/customers");
	const open = page.getByRole("button", {
		name: `Open customer: ${customer.company}`,
		exact: true,
	});
	const summary = page.locator(".customer-identity").filter({ has: open });
	await clickSummaryMetadata(page, open, summary.locator(".customer-contact"));
	await selectedSource(page, "customer", customer.id);
	await expect(
		page.getByRole("article", { name: customer.company, exact: true }),
	).toBeVisible();
});

test("social metadata opens exact real sample posts and disconnected channels", async ({
	office,
	page,
}) => {
	const { workspace } = await samples(office, page);
	const post = workspace.posts[0];
	if (!post) throw new Error("Real sample post is missing");
	const channel = workspace.connections.find(
		(item) => item.id === post.connectionId,
	);
	if (!channel) throw new Error("The sample post's actual channel is missing");
	await page.goto("/social");
	const openPost = page.getByRole("button", {
		name: `Open post: ${post.content}`,
		exact: true,
	});
	const postSummary = page
		.locator(".social-post-open")
		.filter({ has: openPost });
	await clickSummaryMetadata(
		page,
		openPost,
		postSummary.locator(".social-post-metadata"),
	);
	await selectedSource(page, "post", post.id);
	const details = page.getByRole("article", {
		name: "Post details",
		exact: true,
	});
	await expect(details).toContainText(post.content);
	await details
		.getByRole("button", { name: "Close details", exact: true })
		.click();
	await expect(details).toHaveCount(0);
	const openChannel = page.getByRole("button", {
		name: `Open channel: ${channel.name}`,
		exact: true,
	});
	const channelSummary = page
		.locator(".social-channel-open")
		.filter({ has: openChannel });
	await clickSummaryMetadata(
		page,
		openChannel,
		channelSummary.locator(".social-channel-platform"),
	);
	await selectedSource(page, "connection", channel.id);
	const channelDetails = page.getByRole("article", {
		name: channel.name,
		exact: true,
	});
	await expect(channelDetails).toContainText(channel.status);
});

// Disabled reports retain their native disabled button guard. No forced/mocked
// busy state is introduced here: real busy/modal behavior has separate coverage.
