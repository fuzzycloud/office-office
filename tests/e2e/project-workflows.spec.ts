import type { Page } from "@playwright/test";
import type { Board, Project, Task } from "../../apps/web/src/api";
import { expect, type Office, test } from "./fixtures";

async function starter(office: Office, page: Page) {
	const { token } = await office.bootstrap(true);
	const response = await office.rpc("GetWorkspace", {}, token);
	const workspace = (await response.json()) as {
		tasks: Task[];
		boards: Board[];
		projects: Project[];
	};
	const task = workspace.tasks.find(
		(item) => item.title === "Sample task — plan launch",
	);
	if (!task) throw new Error("RPC sample task missing");
	const board = workspace.boards.find((item) => item.id === task.boardId);
	const project = workspace.projects.find((item) => item.id === task.projectId);
	if (!board || !project) throw new Error("RPC sample task context missing");
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	return { token, task, board, project };
}

test("list and board views retain filters, exact task selection and browser history", async ({
	office,
	page,
}) => {
	const { task, board, project } = await starter(office, page);
	await page.goto("/projects");
	await expect(
		page.getByRole("tab", { name: "List", exact: true }),
	).toHaveAttribute("aria-selected", "true");
	await page.getByLabel("Project", { exact: true }).selectOption(project.id);
	await page
		.getByRole("combobox", { name: "Board", exact: true })
		.selectOption(board.id);
	const search = page.getByRole("textbox", {
		name: "Search tasks",
		exact: true,
	});
	await search.fill("plan launch");
	await page
		.getByLabel("Priority", { exact: true })
		.selectOption(task.priority);
	if (task.assigneeId)
		await page
			.getByLabel("Owner", { exact: true })
			.selectOption(task.assigneeId);
	await expect(
		page.getByRole("table", { name: "Board tasks", exact: true }),
	).toBeVisible();
	await page.getByRole("tab", { name: "Board", exact: true }).click();
	await expect(
		page.getByRole("tab", { name: "Board", exact: true }),
	).toHaveAttribute("aria-selected", "true");
	await expect(search).toHaveValue("plan launch");
	await page.getByRole("tab", { name: "List", exact: true }).click();
	await page
		.getByRole("button", { name: `Open task: ${task.title}`, exact: true })
		.click();
	const detail = page.getByRole("dialog", { name: task.title, exact: true });
	await expect(detail).toBeVisible();
	await expect
		.poll(() => new URL(page.url()).searchParams.get("sourceId"))
		.toBe(task.id);
	expect(new URL(page.url()).searchParams.get("sourceKind")).toBe("task");
	await page.goBack();
	await expect(detail).toHaveCount(0);
	await expect(search).toHaveValue("plan launch");
	await page.goForward();
	await expect(detail).toBeVisible();
	await page.reload();
	await expect(detail).toBeVisible();
	await expect(search).toHaveValue("plan launch");
	await expect(page.getByLabel("Priority", { exact: true })).toHaveValue(
		task.priority,
	);
	await expect(
		page.getByRole("combobox", { name: "Board", exact: true }),
	).toHaveValue(board.id);
	await detail
		.getByRole("button", { name: "Close task details", exact: true })
		.first()
		.click();
	await expect(detail).toHaveCount(0);
	await expect(search).toHaveValue("plan launch");
	await expect(
		page.getByRole("button", { name: `Open task: ${task.title}`, exact: true }),
	).toBeFocused();
});

test("desktop task details stay alongside the list and keep the discussion draft through mobile resize", async ({
	office,
	page,
}) => {
	const { task } = await starter(office, page);
	await page.goto(`/projects?sourceKind=task&sourceId=${task.id}`);
	const detail = page.getByRole("dialog", { name: task.title, exact: true });
	await expect(detail).toBeVisible();
	await expect(page.locator("dialog:modal")).toHaveCount(0);
	const draft = detail.getByLabel("Add a comment", { exact: true });
	await draft.fill("Sample unsent discussion context.");
	const comments = detail.getByRole("tab", { name: /^Comments/ });
	const activity = detail.getByRole("tab", { name: "Activity", exact: true });
	await comments.focus();
	await page.keyboard.press("ArrowRight");
	await expect(activity).toHaveAttribute("aria-selected", "true");
	await expect(activity).toBeFocused();
	await page.keyboard.press("ArrowLeft");
	await expect(comments).toHaveAttribute("aria-selected", "true");
	await expect(draft).toHaveValue("Sample unsent discussion context.");
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.focus();
	await page.keyboard.press("ControlOrMeta+k");
	await expect(
		page.getByRole("dialog", { name: "Workspace commands", exact: true }),
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(draft).toHaveValue("Sample unsent discussion context.");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(detail).toBeVisible();
	await expect(page.locator("dialog:modal")).toHaveCount(1);
	await expect(draft).toHaveValue("Sample unsent discussion context.");
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.keyboard.press("Escape");
	await expect(detail).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: `Open task: ${task.title}`, exact: true }),
	).toBeFocused();
});

test("missing task links provide recovery without opening a different task or clearing filters", async ({
	office,
	page,
}) => {
	const { task, project, board } = await starter(office, page);
	await page.goto(
		`/projects?projectId=${project.id}&boardId=${board.id}&q=plan&sourceKind=task&sourceId=missing-task`,
	);
	await expect(
		page.getByRole("alert").filter({ hasText: "Task unavailable" }),
	).toBeVisible();
	await expect(
		page.getByRole("dialog", { name: task.title, exact: true }),
	).toHaveCount(0);
	await page
		.getByRole("button", { name: "Clear task link", exact: true })
		.click();
	await expect
		.poll(() => new URL(page.url()).searchParams.get("sourceId"))
		.toBeNull();
	await expect(
		page.getByRole("textbox", { name: "Search tasks", exact: true }),
	).toHaveValue("plan");
	await expect(
		page.getByRole("button", { name: `Open task: ${task.title}`, exact: true }),
	).toBeVisible();
});

test("a concurrent task edit retains the stale draft and reloads the winner only on request", async ({
	office,
	page,
}) => {
	const { token, task } = await starter(office, page);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample concurrent writer",
				kind: "agent",
				role: "manager",
				status: "active",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { secret } = await created.json();
	const exchanged = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchanged.ok()).toBeTruthy();
	const writer = (await exchanged.json()).token as string;
	await page.goto(`/projects?sourceKind=task&sourceId=${task.id}`);
	const detail = page.getByRole("dialog", { name: task.title, exact: true });
	await detail.getByRole("button", { name: "Edit task", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Edit task", exact: true });
	await editor
		.getByLabel("Task title", { exact: true })
		.fill("Sample local unsaved title");
	const remote = await office.rpc(
		"SaveTask",
		{ task: { ...task, title: "Sample newer task title" } },
		writer,
	);
	expect(remote.ok()).toBeTruthy();
	await editor.getByRole("button", { name: "Save task", exact: true }).click();
	await expect(editor).toBeVisible();
	await expect(editor.getByRole("alert")).toContainText(
		/changed|revision conflict|newer version/i,
	);
	await expect(editor.getByLabel("Task title", { exact: true })).toHaveValue(
		"Sample local unsaved title",
	);
	const saved = await (
		await office.rpc("GetTask", { id: task.id }, token)
	).json();
	expect(saved.task.title).toBe("Sample newer task title");
	await editor
		.getByRole("button", { name: "Reload latest task", exact: true })
		.click();
	await expect(editor.getByLabel("Task title", { exact: true })).toHaveValue(
		"Sample newer task title",
	);
	await editor
		.getByLabel("Task title", { exact: true })
		.fill("Sample reviewed final task");
	await editor.getByRole("button", { name: "Save task", exact: true }).click();
	await expect(editor).toHaveCount(0);
	await expect(
		page.getByRole("heading", {
			name: "Sample reviewed final task",
			exact: true,
		}),
	).toBeVisible();
});

test("task editor stays usable and keeps its draft when resized over the detail pane", async ({
	office,
	page,
}) => {
	const { task } = await starter(office, page);
	await page.goto(`/projects?sourceKind=task&sourceId=${task.id}`);
	const detail = page.getByRole("dialog", { name: task.title, exact: true });
	await detail.getByRole("button", { name: "Edit task", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Edit task", exact: true });
	const title = editor.getByLabel("Task title", { exact: true });
	await title.fill("Sample retained editor draft");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(title).toBeVisible();
	await title.fill("Sample retained editor draft on mobile");
	await page.keyboard.press("Escape");
	await expect(editor).toHaveCount(0);
	await expect(detail).toBeVisible();
	await expect(page.locator("dialog:modal")).toHaveCount(1);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await expect(page.locator("dialog:modal")).toHaveCount(0);
	await expect(detail).toBeVisible();
});

for (const kind of ["board", "project"] as const)
	test(`invalid ${kind} source never selects unrelated sample work`, async ({
		office,
		page,
	}) => {
		await starter(office, page);
		await page.goto(`/projects?sourceKind=${kind}&sourceId=missing`);
		await expect(
			page.getByRole("alert").filter({
				hasText: kind === "board" ? "Board unavailable" : "Project unavailable",
			}),
		).toBeVisible();
		await expect(page.getByRole("button", { name: /^Open task:/ })).toHaveCount(
			0,
		);
		await page
			.getByRole("button", { name: `Clear ${kind} link`, exact: true })
			.click();
		await expect(
			page.getByRole("button", { name: /^Open task:/ }).first(),
		).toBeVisible();
	});

test("global project creation cancellation preserves filtered selection", async ({
	office,
	page,
}) => {
	const { task, project, board } = await starter(office, page);
	await page.goto(
		`/projects?projectId=${project.id}&boardId=${board.id}&view=board&q=plan&sourceKind=task&sourceId=${task.id}`,
	);
	const before = page.url();
	await page.getByRole("button", { name: "Add project", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Add project", exact: true });
	await expect(editor).toBeVisible();
	await editor.getByRole("button", { name: "Cancel", exact: true }).click();
	const after = new URL(page.url()),
		prior = new URL(before);
	expect(after.searchParams.get("create")).toBeNull();
	for (const key of [
		"projectId",
		"boardId",
		"view",
		"q",
		"sourceKind",
		"sourceId",
	])
		expect(after.searchParams.get(key)).toBe(prior.searchParams.get(key));
	await expect(
		page.getByRole("dialog", { name: task.title, exact: true }),
	).toBeVisible();
});

test("creating a project from an archived filter reveals the saved active project", async ({
	office,
	page,
}) => {
	await starter(office, page);
	await page.goto("/projects?status=archived");
	await page.getByRole("button", { name: "Add project", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Add project", exact: true });
	await editor
		.getByLabel("Project name", { exact: true })
		.fill("Sample newly created active project");
	await editor
		.getByRole("button", { name: "Create project", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	await expect(
		page.getByRole("heading", {
			name: "Sample newly created active project",
			exact: true,
		}),
	).toBeVisible();
	await expect(
		page.getByRole("combobox", { name: "Project status", exact: true }),
	).toHaveValue("");
	await page.reload();
	await expect(
		page.getByRole("heading", {
			name: "Sample newly created active project",
			exact: true,
		}),
	).toBeVisible();
});

test("conflicting project source selectors show recovery instead of unrelated work", async ({
	office,
	page,
}) => {
	const { token, project } = await starter(office, page);
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	const other = workspace.projects.find(
		(item: { id: string }) => item.id !== project.id,
	);
	expect(other).toBeTruthy();
	await page.goto(
		`/projects?projectId=${project.id}&sourceKind=project&sourceId=${other.id}`,
	);
	await expect(
		page.getByRole("alert").filter({ hasText: "Project unavailable" }),
	).toBeVisible();
	await expect(page.getByRole("button", { name: /^Open task:/ })).toHaveCount(
		0,
	);
	await page
		.getByRole("button", { name: "Clear project link", exact: true })
		.click();
	await expect(
		page.getByRole("heading", { name: project.name, exact: true }),
	).toBeVisible();
});
