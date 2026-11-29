import { expect, type Office, test } from "./fixtures";

type Kind = "project" | "board" | "task";
type FixtureRecord = {
	id: string;
	revision?: number;
	[field: string]: unknown;
};
const methods = {
	project: "SaveProject",
	board: "SaveBoard",
	task: "SaveTask",
};
const collections = { project: "projects", board: "boards", task: "tasks" };

async function save(
	office: Office,
	token: string,
	kind: Kind,
	record: unknown,
) {
	return office.rpc(methods[kind], { [kind]: record }, token);
}

async function seed(office: Office) {
	const { token, user } = await office.bootstrap(false);
	const projectResponse = await save(office, token, "project", {
		name: "Sample revision project",
		status: "active",
		ownerId: user.id,
	});
	expect(projectResponse.ok()).toBeTruthy();
	const { project } = (await projectResponse.json()) as {
		project: FixtureRecord;
	};
	const boardResponse = await save(office, token, "board", {
		projectId: project.id,
		name: "Sample custom board",
		columns: ["Ready", "In progress", "Done"],
	});
	expect(boardResponse.ok()).toBeTruthy();
	const { board } = (await boardResponse.json()) as { board: FixtureRecord };
	const taskResponse = await save(office, token, "task", {
		projectId: project.id,
		boardId: board.id,
		column: "Ready",
		title: "Sample revision task",
		description: "Sample original task context.",
		assigneeId: user.id,
		priority: "medium",
	});
	expect(taskResponse.ok()).toBeTruthy();
	const { task } = (await taskResponse.json()) as { task: FixtureRecord };
	return { token, records: { project, board, task } };
}

async function manager(office: Office, token: string) {
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample revision writer",
				kind: "agent",
				role: "manager",
				status: "active",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { secret, agentKey } = await created.json();
	const exchanged = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchanged.ok()).toBeTruthy();
	return {
		token: (await exchanged.json()).token as string,
		keyId: agentKey.id as string,
	};
}

test("project, default board, custom board and task saves return their initial revision", async ({
	office,
}) => {
	const { token, records } = await seed(office);
	for (const record of Object.values(records)) expect(record.revision).toBe(1);
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	const mainBoard = workspace.boards.find(
		(board: { name: string }) => board.name === "Main board",
	);
	expect(mainBoard).toMatchObject({
		projectId: records.project.id,
		revision: 1,
	});
});

for (const kind of ["project", "board", "task"] as const) {
	test(`${kind}: a stale human save cannot overwrite an AI edit or append activity`, async ({
		office,
	}) => {
		const { token, records } = await seed(office);
		const writer = await manager(office, token);
		const field = kind === "task" ? "title" : "name";
		const original = records[kind];
		const winningResponse = await save(office, writer.token, kind, {
			...original,
			[field]: "Sample remote winner",
		});
		expect(winningResponse.ok()).toBeTruthy();
		const winning = (await winningResponse.json())[kind];
		const before = await (await office.rpc("GetWorkspace", {}, token)).json();
		const stale = await save(office, token, kind, {
			...original,
			[field]: "Sample stale draft",
		});
		expect(stale.status()).toBe(409);
		const after = await (await office.rpc("GetWorkspace", {}, token)).json();
		expect(after.activity).toEqual(before.activity);
		expect(
			after[collections[kind]].find(
				(record: FixtureRecord) => record.id === original.id,
			),
		).toMatchObject({ [field]: "Sample remote winner", revision: 2 });
		const latest = await save(office, token, kind, {
			...winning,
			[field]: "Sample reviewed update",
		});
		expect(latest.ok()).toBeTruthy();
		expect((await latest.json())[kind]).toMatchObject({
			id: original.id,
			revision: 3,
		});
	});

	test(`${kind}: omitting an existing record revision cannot bypass the conflict guard`, async ({
		office,
	}) => {
		const { token, records } = await seed(office);
		const unsigned = { ...records[kind] };
		delete unsigned.revision;
		const field = kind === "task" ? "title" : "name";
		const before = await (await office.rpc("GetWorkspace", {}, token)).json();
		const response = await save(office, token, kind, {
			...unsigned,
			[field]: "Sample unsigned overwrite",
		});
		expect(response.status()).toBe(409);
		const after = await (await office.rpc("GetWorkspace", {}, token)).json();
		expect(after.activity).toEqual(before.activity);
		expect(after[collections[kind]]).toEqual(before[collections[kind]]);
	});
}

test("focused project and board reads are authorized, side-effect-free and deny revoked AI credentials", async ({
	office,
}) => {
	const { token, records } = await seed(office);
	const writer = await manager(office, token);
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	for (const [method, kind] of [
		["GetProject", "project"],
		["GetBoard", "board"],
	] as const) {
		const response = await office.rpc(
			method,
			{ id: records[kind].id },
			writer.token,
		);
		expect(response.ok()).toBeTruthy();
		expect((await response.json())[kind]).toMatchObject(records[kind]);
		expect((await office.rpc(method, { id: records[kind].id })).status()).toBe(
			401,
		);
		expect(
			(await office.rpc(method, { id: "missing-record" }, token)).status(),
		).toBe(404);
	}
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(after.activity).toEqual(before.activity);
	const revoked = await office.rpc(
		"RevokeAgentKey",
		{ id: writer.keyId },
		token,
	);
	expect(revoked.ok()).toBeTruthy();
	for (const [method, kind] of [
		["GetProject", "project"],
		["GetBoard", "board"],
	] as const) {
		expect(
			(
				await office.rpc(method, { id: records[kind].id }, writer.token)
			).status(),
		).toBe(401);
	}
});

test("revision-checked board moves retain exact discussion identity and references across restart", async ({
	office,
}) => {
	const { token, records } = await seed(office);
	const writer = await manager(office, token);
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	const member = workspace.members.find(
		(item: { kind: string }) => item.kind === "agent",
	);
	const reportResponse = await office.rpc(
		"SaveReport",
		{
			report: {
				title: "Sample linked movement report",
				body: "Sample exact research context.",
				projectId: records.project.id,
				kind: "research",
				status: "draft",
			},
		},
		token,
	);
	expect(reportResponse.ok()).toBeTruthy();
	const { report } = await reportResponse.json();
	const commentResponse = await office.rpc(
		"SaveTaskComment",
		{
			taskId: records.task.id,
			body: "Sample stable discussion reference.",
			mentionIds: [member.id],
			references: [
				{ kind: "report", id: report.id, revision: report.revision },
			],
		},
		writer.token,
	);
	expect(commentResponse.ok()).toBeTruthy();
	const { comment } = await commentResponse.json();
	const boardResponse = await save(office, token, "board", {
		projectId: records.project.id,
		name: "Sample moved board",
		columns: ["Queued", "Done"],
	});
	expect(boardResponse.ok()).toBeTruthy();
	const { board } = await boardResponse.json();
	const moved = await save(office, token, "task", {
		...records.task,
		boardId: board.id,
		column: "Queued",
	});
	expect(moved.ok()).toBeTruthy();
	const { task } = await moved.json();
	expect(task.id).toBe(records.task.id);
	expect(task.revision).toBe(2);
	const before = await (
		await office.rpc("ListTaskDiscussion", { taskId: task.id }, token)
	).json();
	expect(before.comments).toEqual([comment]);
	await office.restart();
	const current = await (
		await office.rpc("GetTask", { id: task.id }, token)
	).json();
	expect(current.task.boardId).toBe(board.id);
	const after = await (
		await office.rpc("ListTaskDiscussion", { taskId: task.id }, token)
	).json();
	expect(after.comments).toEqual([comment]);
});
