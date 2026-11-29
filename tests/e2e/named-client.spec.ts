import { expect, test } from "./fixtures";

test("named record reads are focused, authorized and side-effect free", async ({
	office,
}) => {
	const { token, user } = await office.bootstrap(true);
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	const task = before.tasks[0];
	for (const [method, id, field] of [
		["GetMember", user.id, "member"],
		["GetTask", task.id, "task"],
	]) {
		const response = await office.rpc(method, { id }, token);
		expect(response.status(), method).toBe(200);
		const body = await response.json();
		expect(Object.keys(body)).toEqual([field]);
		expect(body[field].id).toBe(id);
		expect(body[field]).not.toHaveProperty("password");
		expect((await office.rpc(method, { id })).status()).toBe(401);
		expect((await office.rpc(method, { id }, "invalid")).status()).toBe(401);
		expect((await office.rpc(method, { id: "missing" }, token)).status()).toBe(
			404,
		);
	}
	const afterReads = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(afterReads.activity).toEqual(before.activity);
	const memberResponse = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Named reader",
				kind: "agent",
				role: "viewer",
				status: "active",
			},
		},
		token,
	);
	expect(memberResponse.ok()).toBeTruthy();
	const { member, secret } = await memberResponse.json();
	const exchange = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchange.ok()).toBeTruthy();
	const { token: agentToken } = await exchange.json();
	const beforeAgentReads = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	expect(
		(await office.rpc("GetMember", { id: user.id }, agentToken)).status(),
	).toBe(200);
	expect(
		(await office.rpc("GetTask", { id: task.id }, agentToken)).status(),
	).toBe(200);
	const afterAgentReads = await (
		await office.rpc("GetWorkspace", {}, token)
	).json();
	expect(afterAgentReads.activity).toEqual(beforeAgentReads.activity);
	expect(
		(
			await office.rpc(
				"SaveMember",
				{ member: { ...member, status: "inactive" } },
				token,
			)
		).ok(),
	).toBeTruthy();
	expect(
		(await office.rpc("GetMember", { id: user.id }, agentToken)).status(),
	).toBe(401);
	expect(
		(await office.rpc("GetTask", { id: task.id }, agentToken)).status(),
	).toBe(401);
});
