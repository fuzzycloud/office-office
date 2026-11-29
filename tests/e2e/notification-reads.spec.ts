import { expect, type Office, test } from "./fixtures";

async function agent(
	office: Office,
	admin: string,
	name: string,
	role: string,
) {
	const response = await office.rpc(
		"SaveMember",
		{ member: { name, kind: "agent", role, status: "active" } },
		admin,
	);
	expect(response.ok()).toBeTruthy();
	const receipt = await response.json();
	const exchange = await office.rpc("ExchangeAgentKey", {
		key: receipt.secret,
	});
	expect(exchange.ok()).toBeTruthy();
	return {
		token: (await exchange.json()).token as string,
		keyId: receipt.agentKey.id as string,
		member: receipt.member,
	};
}
async function send(
	office: Office,
	token: string,
	recipientId: string,
	title: string,
	sourceKind = "",
	sourceId = "",
) {
	const response = await office.rpc(
		"CreateNotification",
		{
			requestId: crypto.randomUUID(),
			title,
			body: "Sample request for focused notification reading.",
			kind: "response_request",
			recipientIds: [recipientId],
			sourceKind,
			sourceId,
		},
		token,
	);
	expect(response.ok()).toBeTruthy();
	return (await response.json()).notifications[0];
}

test("focused notification reads preserve privacy, exact IDs beyond pagination and unread state", async ({
	office,
}) => {
	const { token: admin } = await office.bootstrap(false);
	const sender = await agent(office, admin, "Sample focused sender", "manager");
	const recipient = await agent(
		office,
		admin,
		"Sample focused recipient",
		"viewer",
	);
	const outsider = await agent(
		office,
		admin,
		"Sample unrelated reader",
		"member",
	);
	const target = await send(
		office,
		sender.token,
		recipient.member.id,
		"Sample oldest exact request",
	);
	for (let index = 0; index < 21; index++)
		await send(
			office,
			sender.token,
			recipient.member.id,
			`Sample later request ${index}`,
		);
	const firstPage = await (
		await office.rpc(
			"ListNotifications",
			{ scope: "inbox", pageSize: 20 },
			recipient.token,
		)
	).json();
	expect(
		firstPage.notifications.some(
			(item: { id: string }) => item.id === target.id,
		),
	).toBe(false);
	const before = await (
		await office.rpc(
			"PollNotifications",
			{ cursor: "", pageSize: 100 },
			recipient.token,
		)
	).json();
	for (const token of [admin, sender.token, recipient.token]) {
		const response = await office.rpc(
			"GetNotification",
			{ id: target.id },
			token,
		);
		expect(response.ok()).toBeTruthy();
		const { notification } = await response.json();
		expect(notification).toEqual(target);
		expect(String(notification.readAt ?? 0)).toBe("0");
		expect(notification.status).toBe("pending");
	}
	const foreign = await office.rpc(
		"GetNotification",
		{ id: target.id },
		outsider.token,
	);
	const missing = await office.rpc(
		"GetNotification",
		{ id: "missing-notification" },
		outsider.token,
	);
	expect(foreign.status()).toBe(404);
	expect(missing.status()).toBe(404);
	expect((await foreign.json()).message).toBe((await missing.json()).message);
	const after = await (
		await office.rpc(
			"PollNotifications",
			{ cursor: "", pageSize: 100 },
			recipient.token,
		)
	).json();
	expect(after).toEqual(before);
});

test("focused notification reads authenticate first and recheck live roles and AI credentials", async ({
	office,
}) => {
	const { token: admin } = await office.bootstrap(false);
	const sender = await agent(office, admin, "Sample live sender", "manager");
	const recipient = await agent(
		office,
		admin,
		"Sample live recipient",
		"member",
	);
	const outsider = await agent(
		office,
		admin,
		"Sample changing reader",
		"member",
	);
	const target = await send(
		office,
		sender.token,
		recipient.member.id,
		"Sample live policy request",
	);
	expect(
		(await office.rpc("GetNotification", { id: target.id })).status(),
	).toBe(401);
	expect(
		(
			await office.rpc("GetNotification", { id: "missing-notification" })
		).status(),
	).toBe(401);
	expect(
		(
			await office.rpc("GetNotification", { id: target.id }, outsider.token)
		).status(),
	).toBe(404);
	expect(
		(
			await office.rpc(
				"SaveMember",
				{ member: { ...outsider.member, role: "admin" } },
				admin,
			)
		).ok(),
	).toBeTruthy();
	expect(
		(
			await office.rpc("GetNotification", { id: target.id }, outsider.token)
		).ok(),
	).toBeTruthy();
	expect(
		(
			await office.rpc(
				"SaveMember",
				{ member: { ...outsider.member, role: "member" } },
				admin,
			)
		).ok(),
	).toBeTruthy();
	expect(
		(
			await office.rpc("GetNotification", { id: target.id }, outsider.token)
		).status(),
	).toBe(404);
	expect(
		(await office.rpc("RevokeAgentKey", { id: recipient.keyId }, admin)).ok(),
	).toBeTruthy();
	expect(
		(
			await office.rpc("GetNotification", { id: target.id }, recipient.token)
		).status(),
	).toBe(401);
	expect(
		(
			await office.rpc(
				"SaveMember",
				{ member: { ...sender.member, status: "inactive" } },
				admin,
			)
		).ok(),
	).toBeTruthy();
	expect(
		(
			await office.rpc("GetNotification", { id: target.id }, sender.token)
		).status(),
	).toBe(401);
	expect(
		(await office.rpc("GetNotification", { id: target.id }, admin)).ok(),
	).toBeTruthy();
});

test("a visible notification stays readable after its source comment is soft deleted", async ({
	office,
}) => {
	const { token: admin } = await office.bootstrap(false);
	const recipient = await agent(
		office,
		admin,
		"Sample source recipient",
		"member",
	);
	const { project } = await (
		await office.rpc(
			"SaveProject",
			{ project: { name: "Sample source project", status: "active" } },
			admin,
		)
	).json();
	const { board } = await (
		await office.rpc(
			"SaveBoard",
			{
				board: {
					projectId: project.id,
					name: "Sample source board",
					columns: ["Todo", "Done"],
				},
			},
			admin,
		)
	).json();
	const { task } = await (
		await office.rpc(
			"SaveTask",
			{
				task: {
					projectId: project.id,
					boardId: board.id,
					column: "Todo",
					title: "Sample source task",
					priority: "medium",
				},
			},
			admin,
		)
	).json();
	const { comment } = await (
		await office.rpc(
			"SaveTaskComment",
			{
				taskId: task.id,
				body: "Sample source comment.",
				responseRecipientIds: [recipient.member.id],
			},
			admin,
		)
	).json();
	const createdInbox = await (
		await office.rpc(
			"ListNotifications",
			{ scope: "inbox", pageSize: 100 },
			recipient.token,
		)
	).json();
	const notification = createdInbox.notifications.find(
		(item: { sourceId: string }) => item.sourceId === comment.id,
	);
	expect(notification).toBeTruthy();
	const removed = await office.rpc(
		"DeleteTaskComment",
		{
			taskId: task.id,
			commentId: comment.id,
			expectedRevision: comment.revision,
		},
		admin,
	);
	expect(removed.ok()).toBeTruthy();
	const before = await (
		await office.rpc(
			"ListNotifications",
			{ scope: "inbox", pageSize: 100 },
			recipient.token,
		)
	).json();
	const current = before.notifications.find(
		(item: { id: string }) => item.id === notification.id,
	);
	expect(current).toBeTruthy();
	const response = await office.rpc(
		"GetNotification",
		{ id: notification.id },
		recipient.token,
	);
	expect(response.ok()).toBeTruthy();
	expect((await response.json()).notification).toEqual(current);
	const after = await (
		await office.rpc(
			"ListNotifications",
			{ scope: "inbox", pageSize: 100 },
			recipient.token,
		)
	).json();
	expect(after).toEqual(before);
});
