import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

async function openDiscussion(office: Office, page: Page, body: string) {
	const { token } = await office.bootstrap();
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	const project = workspace.projects[0];
	expect(project).toBeDefined();
	const created = await office.rpc(
		"SaveProjectMessage",
		{
			message: {
				projectId: project.id,
				body,
				parentId: "",
				mentionIds: [],
				references: [],
				responseRecipientIds: [],
			},
			expectedRevision: 0,
		},
		token,
	);
	expect(
		created.ok(),
		"sample project message is created through RPC",
	).toBeTruthy();
	const { message } = await created.json();
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`/projects?sourceKind=project&sourceId=${project.id}`);
	const discussion = page.getByRole("region", {
		name: "Project discussion",
		exact: true,
	});
	const row = discussion.locator(`#source-project_message-${message.id}`);
	await expect(row).toContainText(body);
	return { token, project, message, discussion, row };
}

async function editMessageExternally(
	office: Office,
	token: string,
	message: Record<string, unknown>,
	body: string,
) {
	const response = await office.rpc(
		"SaveProjectMessage",
		{
			message: { ...message, body },
			expectedRevision: message.revision,
		},
		token,
	);
	expect(
		response.ok(),
		"external edit uses the observed message revision",
	).toBeTruthy();
	const { message: updated } = await response.json();
	expect(updated.revision).toBeGreaterThan(message.revision as number);
	return updated;
}

test("task conversion rejects a refreshed message revision and preserves its title draft", async ({
	office,
	page,
}) => {
	const originalBody = "Sample: investigate project feedback";
	const { token, project, message, discussion, row } = await openDiscussion(
		office,
		page,
		originalBody,
	);
	await row
		.getByRole("button", { name: "Create task from message", exact: true })
		.click();
	const form = discussion.getByRole("form", {
		name: "Create task from message",
		exact: true,
	});
	const title = "Sample: follow up from the observed message revision";
	await form.getByLabel("Task title", { exact: true }).fill(title);

	const externalBody = "Sample: project message changed during conversion";
	await editMessageExternally(office, token, message, externalBody);
	await discussion
		.getByRole("button", { name: "Refresh discussion", exact: true })
		.click();
	await expect(row).toContainText(externalBody);
	await expect(form.getByLabel("Task title", { exact: true })).toHaveValue(
		title,
	);
	await form.getByRole("button", { name: "Create task", exact: true }).click();

	await expect(discussion.getByRole("alert")).toContainText(
		/changed|stale|conflict|revision/i,
	);
	await expect(form).toBeVisible();
	await expect(form.getByLabel("Task title", { exact: true })).toHaveValue(
		title,
	);
	await expect(
		row.getByRole("link", { name: "Open created task", exact: true }),
	).toHaveCount(0);

	const afterDiscussion = await (
		await office.rpc("ListProjectDiscussion", { projectId: project.id }, token)
	).json();
	const afterMessage = afterDiscussion.messages.find(
		(item: { id: string }) => item.id === message.id,
	);
	expect(afterMessage.body).toBe(externalBody);
	expect(afterMessage.linkedTaskId).toBeFalsy();
	const afterWorkspace = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	expect(
		afterWorkspace.tasks.some(
			(item: { title: string }) => item.title === title,
		),
	).toBe(false);
});

test("delete confirmation rejects a refreshed message revision without deleting it", async ({
	office,
	page,
}) => {
	const originalBody = "Sample: retain this discussion message";
	const { token, project, message, discussion, row } = await openDiscussion(
		office,
		page,
		originalBody,
	);
	await row
		.getByRole("button", { name: "Delete message", exact: true })
		.click();
	await expect(
		row.getByText("Delete this message?", { exact: true }),
	).toBeVisible();

	const externalBody = "Sample: message edited before delete confirmation";
	await editMessageExternally(office, token, message, externalBody);
	await discussion
		.getByRole("button", { name: "Refresh discussion", exact: true })
		.click();
	await expect(row).toContainText(externalBody);
	await expect(
		row.getByText("Delete this message?", { exact: true }),
	).toBeVisible();
	await row
		.getByRole("button", { name: "Confirm delete message", exact: true })
		.click();

	await expect(discussion.getByRole("alert")).toContainText(
		/changed|stale|conflict|revision/i,
	);
	await expect(row).toContainText(externalBody);
	await expect(row.getByText("Message deleted", { exact: true })).toHaveCount(
		0,
	);
	await expect(
		row.getByText("Delete this message?", { exact: true }),
	).toBeVisible();

	const after = await (
		await office.rpc("ListProjectDiscussion", { projectId: project.id }, token)
	).json();
	const persisted = after.messages.find(
		(item: { id: string }) => item.id === message.id,
	);
	expect(persisted.body).toBe(externalBody);
	expect(persisted.deleted ?? false).toBe(false);
});

test("lost task conversion response retries the exact command after restart without duplicates", async ({
	office,
	page,
}) => {
	const originalBody = "Sample: preserve this source revision after retry";
	const { token, project, message, discussion, row } = await openDiscussion(
		office,
		page,
		originalBody,
	);
	await row
		.getByRole("button", { name: "Create task from message", exact: true })
		.click();
	const form = discussion.getByRole("form", {
		name: "Create task from message",
		exact: true,
	});
	const taskTitle = "Sample: retry the original conversion";
	await form.getByLabel("Task title", { exact: true }).fill(taskTitle);
	const selectedBoard = await form
		.getByLabel("Task board", { exact: true })
		.inputValue();
	expect(selectedBoard).toBeTruthy();

	const commandPayloads: unknown[] = [];
	let commandCount = 0;
	await page.route(
		"**/rpc/office.v1.OfficeService/CreateTaskFromMessage",
		async (route) => {
			commandCount += 1;
			commandPayloads.push(route.request().postDataJSON());
			const response = await route.fetch();
			expect(
				response.ok(),
				"server commits the conversion command",
			).toBeTruthy();
			if (commandCount === 1) {
				await response.dispose();
				await route.abort("failed");
				return;
			}
			await route.fulfill({ response });
		},
	);
	await form.getByRole("button", { name: "Create task", exact: true }).click();
	await expect(discussion.getByRole("alert")).toContainText(
		/fetch|network|failed|connection/i,
	);
	await expect(form).toBeVisible();
	await expect(form.getByLabel("Task title", { exact: true })).toHaveValue(
		taskTitle,
	);

	await discussion
		.getByRole("button", { name: "Refresh discussion", exact: true })
		.click();
	await expect(
		row.getByRole("link", { name: "Open created task", exact: true }),
	).toBeVisible();
	await expect(form.getByLabel("Task title", { exact: true })).toHaveValue(
		taskTitle,
	);

	await office.restart();
	await form.getByRole("button", { name: "Create task", exact: true }).click();
	await expect(form).toHaveCount(0);
	await expect(
		row.getByRole("link", { name: "Open created task", exact: true }),
	).toBeVisible();
	expect(commandCount).toBe(2);
	expect(commandPayloads[1]).toEqual(commandPayloads[0]);
	const firstPayload = commandPayloads[0] as {
		messageId: string;
		expectedRevision: number;
		task: {
			projectId: string;
			boardId: string;
			title: string;
			description: string;
		};
	};
	expect(firstPayload).toMatchObject({
		messageId: message.id,
		expectedRevision: message.revision,
		task: {
			projectId: project.id,
			boardId: selectedBoard,
			title: taskTitle,
			description: originalBody,
		},
	});

	const afterDiscussion = await (
		await office.rpc("ListProjectDiscussion", { projectId: project.id }, token)
	).json();
	const persistedMessage = afterDiscussion.messages.find(
		(item: { id: string }) => item.id === message.id,
	);
	const afterWorkspace = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	const linkedTasks = afterWorkspace.tasks.filter(
		(item: { sourceMessageId: string }) => item.sourceMessageId === message.id,
	);
	expect(linkedTasks).toHaveLength(1);
	expect(persistedMessage.linkedTaskId).toBe(linkedTasks[0].id);
	expect(linkedTasks[0]).toMatchObject({
		projectId: project.id,
		boardId: selectedBoard,
		title: taskTitle,
		description: originalBody,
		sourceMessageId: message.id,
		sourceMessageRevision: message.revision,
	});
});
