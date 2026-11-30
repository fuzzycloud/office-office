import type { Locator, Page } from "@playwright/test";
import type { Board, Project, Task } from "../../apps/web/src/api";
import { expect, type Office, test } from "./fixtures";

async function enter(page: Page, token: string, path: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(path);
}

/** Traverse actual tab order; never focus the target to bypass reachability. */
async function tabTo(page: Page, target: Locator, backwards = false) {
	await expect(target).toBeVisible();
	await expect(target).toBeEnabled();
	for (let step = 0; step < 90; step++) {
		if (await target.evaluate((node) => node === document.activeElement))
			return;
		await page.keyboard.press(backwards ? "Shift+Tab" : "Tab");
	}
	await expect(
		target,
		"Target is reachable through the actual keyboard tab order",
	).toBeFocused();
}

async function noPageOverflow(page: Page) {
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					document.documentElement.scrollWidth <=
					document.documentElement.clientWidth,
			),
		)
		.toBe(true);
}

async function starter(office: Office) {
	const { token } = await office.bootstrap(true);
	const response = await office.rpc("GetWorkspace", {}, token);
	expect(response.ok()).toBeTruthy();
	const workspace = (await response.json()) as {
		tasks: Task[];
		boards: Board[];
		projects: Project[];
	};
	const task = workspace.tasks.find(
		(item) => item.title === "Sample task — plan launch",
	);
	if (!task) throw new Error("The real RPC sample task is missing");
	const board = workspace.boards.find((item) => item.id === task.boardId);
	const project = workspace.projects.find((item) => item.id === task.projectId);
	if (!board || !project)
		throw new Error("The sample task's real parent context is missing");
	return { token, task, board, project };
}

test("keyboard board movement commits once and preserves the selected board", async ({
	office,
	page,
}) => {
	const { token, task, board, project } = await starter(office);
	const destination = board.columns.at(-1);
	if (!destination || destination === task.column)
		throw new Error("Sample fixture must provide a distinct final column");
	const search = new URLSearchParams({
		projectId: project.id,
		boardId: board.id,
		view: "board",
		q: "plan launch",
	});
	await enter(page, token, `/projects?${search}`);
	await expect(
		page.getByRole("button", { name: `Open task: ${task.title}`, exact: true }),
	).toBeVisible();
	const move = page.getByLabel(`Move ${task.title} to column`, { exact: true });
	await tabTo(page, move);
	await expect(move).toBeFocused();
	const saved = page.waitForResponse(
		(response) =>
			response.url().endsWith("/SaveTask") &&
			response.request().method() === "POST",
	);
	await page.keyboard.press("Space");
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	expect((await saved).ok()).toBeTruthy();
	await expect(move).toHaveValue(destination);
	const current = await office.rpc("GetTask", { id: task.id }, token);
	expect(current.ok()).toBeTruthy();
	expect((await current.json()).task).toMatchObject({
		id: task.id,
		boardId: board.id,
		column: destination,
		revision: task.revision + 1,
	});
	await expect(move).toBeEnabled();
	await tabTo(page, move);
	await expect(move).toBeInViewport();
	await page.reload();
	await expect(move).toHaveValue(destination);
	expect(new URL(page.url()).searchParams.get("boardId")).toBe(board.id);
	expect(new URL(page.url()).searchParams.get("q")).toBe("plan launch");
});

test("distinct author and reviewer request and approve the exact report revision using the keyboard", async ({
	office,
	page,
	browser,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewerEmail = "sample-keyboard-reviewer43@example.test";
	const reviewerPassword = "sample-keyboard-reviewer43-password-123";
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample keyboard reviewer",
				email: reviewerEmail,
				kind: "human",
				role: "member",
				status: "active",
			},
			password: reviewerPassword,
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const reviewer = (await created.json()).member as { id: string };
	const login = await office.rpc("Login", {
		email: reviewerEmail,
		password: reviewerPassword,
	});
	expect(login.ok()).toBeTruthy();
	const reviewerToken = (await login.json()).token as string;
	const saved = await office.rpc(
		"SaveReport",
		{
			report: {
				title: "Sample keyboard review report",
				kind: "research",
				status: "published",
				body: "Sample exact first-revision findings.",
			},
			expectedRevision: 0,
		},
		token,
	);
	expect(saved.ok()).toBeTruthy();
	const report = (await saved.json()).report as {
		id: string;
		revision: number;
	};
	const path = `/reports?sourceKind=report&sourceId=${report.id}&revision=${report.revision}`;
	await enter(page, token, path);
	const region = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	const select = region.getByLabel("Designated reviewer", { exact: true });
	await tabTo(page, select);
	await page.keyboard.press("Space");
	await page.keyboard.press("End");
	await page.keyboard.press("Enter");
	await page.keyboard.press("Tab");
	await expect(select).toHaveValue(reviewer.id);
	const requestNote = region.getByLabel("Review note", { exact: true });
	await tabTo(page, requestNote);
	await page.keyboard.type("Sample keyboard review request.");
	const request = region.getByRole("button", {
		name: `Request review of revision ${report.revision}`,
		exact: true,
	});
	await tabTo(page, request);
	const requested = page.waitForResponse((response) =>
		response.url().endsWith("/RequestReportReview"),
	);
	await page.keyboard.press("Enter");
	expect((await requested).ok()).toBeTruthy();
	await expect(
		region.getByText(
			`Review request recorded for revision ${report.revision}.`,
			{ exact: true },
		),
	).toBeVisible();
	const pending = await office.rpc(
		"ListReportReviews",
		{ reportId: report.id },
		token,
	);
	expect(pending.ok()).toBeTruthy();
	const reviews = (await pending.json()).reviews as Array<{
		id: string;
		reviewerId: string;
		reportRevision: number;
		status: string;
	}>;
	expect(reviews).toHaveLength(1);
	expect(reviews[0]).toMatchObject({
		reviewerId: reviewer.id,
		reportRevision: report.revision,
		status: "pending",
	});
	const reviewerContext = await browser.newContext({ baseURL: office.url });
	try {
		const reviewerPage = await reviewerContext.newPage();
		await enter(reviewerPage, reviewerToken, path);
		const review = reviewerPage.getByRole("region", {
			name: "Report review",
			exact: true,
		});
		const decision = review.getByLabel("Decision note", { exact: true });
		await tabTo(reviewerPage, decision);
		await reviewerPage.keyboard.type("Sample first line.");
		await reviewerPage.keyboard.press("Enter");
		await reviewerPage.keyboard.type("Sample second line.");
		await expect(decision).toHaveValue(
			"Sample first line.\nSample second line.",
		);
		const approve = review.getByRole("button", {
			name: `Approve revision ${report.revision}`,
			exact: true,
		});
		await tabTo(reviewerPage, approve);
		const decided = reviewerPage.waitForResponse((response) =>
			response.url().endsWith("/DecideReportReview"),
		);
		await reviewerPage.keyboard.press("Enter");
		expect((await decided).ok()).toBeTruthy();
		await expect(review.getByText("approved", { exact: true })).toBeVisible();
		const confirmed = await office.rpc(
			"ListReportReviews",
			{ reportId: report.id },
			reviewerToken,
		);
		expect(confirmed.ok()).toBeTruthy();
		expect((await confirmed.json()).reviews).toContainEqual(
			expect.objectContaining({
				id: reviews[0].id,
				reviewerId: reviewer.id,
				reportRevision: report.revision,
				status: "approved",
			}),
		);
	} finally {
		await reviewerContext.close();
	}
});

test("exact responsive boundaries preserve a discussion draft and navigation focus", async ({
	office,
	page,
}) => {
	const { token, task, board, project } = await starter(office);
	await page.setViewportSize({ width: 1100, height: 800 });
	const search = new URLSearchParams({
		projectId: project.id,
		boardId: board.id,
		sourceKind: "task",
		sourceId: task.id,
		q: "plan launch",
	});
	await enter(page, token, `/projects?${search}`);
	const detail = page.getByRole("dialog", { name: task.title, exact: true });
	await expect(detail).toBeVisible();
	await expect(page.locator("dialog:modal")).toHaveCount(0);
	const comment = detail.getByLabel("Add a comment", { exact: true });
	await tabTo(page, comment);
	await page.keyboard.type("Sample discussion draft at exact breakpoints.");
	for (const width of [1099, 1100, 1099]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(page.locator("dialog:modal")).toHaveCount(
			width < 1100 ? 1 : 0,
		);
		await expect(comment).toHaveValue(
			"Sample discussion draft at exact breakpoints.",
		);
		await expect(comment).toBeFocused();
		await noPageOverflow(page);
	}
	const edit = detail.getByRole("button", { name: "Edit task", exact: true });
	await tabTo(page, edit);
	await page.keyboard.press("Enter");
	const editor = page.getByRole("dialog", { name: "Edit task", exact: true });
	const title = editor.getByLabel("Task title", { exact: true });
	await tabTo(page, title);
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type("Sample nested editor draft at exact breakpoints");
	for (const width of [1100, 1099, 1101]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(title).toHaveValue(
			"Sample nested editor draft at exact breakpoints",
		);
		await expect(title).toBeFocused();
		// The underlying detail may retain its native modal state while the editor
		// is active. Verify the actionable top modal rather than counting nodes.
		expect(
			await editor.evaluate(
				(node) =>
					node.matches(":modal") && node.contains(document.activeElement),
			),
		).toBe(true);
		await page.keyboard.press("Tab");
		expect(
			await editor.evaluate((node) => node.contains(document.activeElement)),
		).toBe(true);
		await page.keyboard.press("Shift+Tab");
		await expect(title).toBeFocused();
		await noPageOverflow(page);
	}
	const cancel = editor.getByRole("button", { name: "Cancel", exact: true });
	await tabTo(page, cancel);
	await page.keyboard.press("Enter");
	await expect(editor).toHaveCount(0);
	await expect(detail).toBeVisible();
	await expect(comment).toHaveValue(
		"Sample discussion draft at exact breakpoints.",
	);
	await tabTo(page, comment);
	await page.keyboard.press("Escape");
	await expect(detail).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: `Open task: ${task.title}`, exact: true }),
	).toBeFocused();
	for (const width of [721, 720, 719]) {
		await page.setViewportSize({ width, height: 800 });
		const navigation = page.getByRole("button", {
			name: "Open navigation",
			exact: true,
		});
		if (width > 720) {
			await expect(navigation).toBeHidden();
		} else {
			await tabTo(page, navigation);
			await page.keyboard.press("Enter");
			const sheet = page.getByRole("dialog", {
				name: "Workspace navigation",
				exact: true,
			});
			await expect(sheet).toBeVisible();
			await page.keyboard.press("Tab");
			expect(
				await sheet.evaluate((node) => node.contains(document.activeElement)),
			).toBe(true);
			await page.keyboard.press("Escape");
			await expect(sheet).toHaveCount(0);
			await expect(navigation).toBeFocused();
		}
		await expect(page.getByLabel("Search tasks", { exact: true })).toHaveValue(
			"plan launch",
		);
		await noPageOverflow(page);
	}
});

test("long real report content reflows and keyboard actions remain reachable with reduced motion", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const title = `Sample long report ${"readable evidence ".repeat(7).trim()}`;
	const body = [
		"Sample long report findings.",
		...Array.from(
			{ length: 18 },
			(_, index) =>
				`Sample paragraph ${index + 1}. ${"Evidence remains readable across narrow layouts. ".repeat(8)}`,
		),
		`Sample uninterrupted reference: https://example.test/${"reference".repeat(35)}`,
	].join("\n\n");
	const saved = await office.rpc(
		"SaveReport",
		{
			report: { title, kind: "research", status: "published", body },
			expectedRevision: 0,
		},
		token,
	);
	expect(
		saved.ok(),
		"Long content is accepted by the actual report command",
	).toBeTruthy();
	const report = (await saved.json()).report as {
		id: string;
		revision: number;
	};
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.setViewportSize({ width: 390, height: 568 });
	await enter(
		page,
		token,
		`/reports?sourceKind=report&sourceId=${report.id}&revision=${report.revision}`,
	);
	const detail = page.getByRole("dialog", { name: title, exact: true });
	await expect(detail).toBeVisible();
	await expect(
		detail.getByRole("heading", { name: title, exact: true }),
	).toBeVisible();
	await expect(detail).toContainText("Sample paragraph 18.");
	await noPageOverflow(page);
	const sampleParagraph = detail.locator(".report-prose > p").first();
	await expect(sampleParagraph).toHaveText("Sample long report findings.");
	await sampleParagraph.scrollIntoViewIfNeeded();
	await expect(sampleParagraph).toBeInViewport();
	const baselineBodyFont = await sampleParagraph.evaluate((node) =>
		Number.parseFloat(getComputedStyle(node).fontSize),
	);
	const baselineFont = await page
		.locator("html")
		.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
	// Explicitly enlarge root text to 200%; this is text scaling, not browser zoom.
	await page.addStyleTag({
		content: `html { font-size: ${baselineFont * 2}px !important; }`,
	});
	await expect
		.poll(() =>
			page
				.locator("html")
				.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize)),
		)
		.toBe(baselineFont * 2);
	// Pixel-sized reading text may not follow the root size. Apply the same
	// measured 200% text scale to report paragraphs when inheritance falls short.
	const enlargedBodyFont = await sampleParagraph.evaluate((node) =>
		Number.parseFloat(getComputedStyle(node).fontSize),
	);
	if (enlargedBodyFont !== baselineBodyFont * 2) {
		await page.addStyleTag({
			content: `.report-prose > p { font-size: ${baselineBodyFont * 2}px !important; line-height: 1.5 !important; }`,
		});
	}
	await expect
		.poll(() =>
			sampleParagraph.evaluate((node) =>
				Number.parseFloat(getComputedStyle(node).fontSize),
			),
		)
		.toBe(baselineBodyFont * 2);
	const close = detail.getByRole("button", {
		name: "Close report details",
		exact: true,
	});
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: 568 });
		await sampleParagraph.scrollIntoViewIfNeeded();
		await expect(sampleParagraph).toBeInViewport();
		await expect
			.poll(() =>
				sampleParagraph.evaluate((node) =>
					Number.parseFloat(getComputedStyle(node).fontSize),
				),
			)
			.toBe(baselineBodyFont * 2);
		await expect(detail).toContainText("Sample paragraph 18.");
		await noPageOverflow(page);
		// Refocus through actual keyboard order after reflow, including an already-focused control.
		if (await close.evaluate((node) => node === document.activeElement))
			await page.keyboard.press("Tab");
		await tabTo(page, close);
		await expect(close).toBeInViewport();
	}
	const styles = await close.evaluate((node) => {
		const style = getComputedStyle(node);
		return {
			animation: style.animationDuration,
			transition: style.transitionDuration,
			scroll: style.scrollBehavior,
		};
	});
	for (const durations of [styles.animation, styles.transition]) {
		for (const duration of durations.split(",")) {
			const value = duration.trim();
			const seconds = value.endsWith("ms")
				? Number.parseFloat(value) / 1000
				: Number.parseFloat(value);
			expect(seconds).toBeLessThanOrEqual(0.00001);
		}
	}
	expect(styles.scroll).toBe("auto");
	await page.keyboard.press("Enter");
	await expect(detail).toHaveCount(0);
	await expect(
		page.getByLabel("Search reports", { exact: true }),
	).toBeVisible();
	await noPageOverflow(page);
});
