import { expect, type Office, test } from "./fixtures";

async function fixture(office: Office, role = "admin") {
	const human = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample session rotation AI",
				kind: "agent",
				role,
				status: "active",
			},
		},
		human.token,
	);
	expect(created.ok()).toBeTruthy();
	const member = (await created.json()).member;
	const workspace = await (
		await office.rpc("ListAgentKeys", {}, human.token)
	).json();
	const keys = workspace.keys.filter(
		(key: { memberId: string }) => key.memberId === member.id,
	);
	expect(keys).toHaveLength(1);
	// Keep the original raw key only in test-local memory, never assertion output.
	const provision = await office.rpc(
		"RotateAgentKey",
		{ memberId: member.id },
		human.token,
	);
	expect(provision.ok()).toBeTruthy();
	const secret = (await provision.json()).secret;
	const exchanged = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchanged.ok()).toBeTruthy();
	return { human, member, token: (await exchanged.json()).token as string };
}

test("own AI key rotation establishes a bounded HttpOnly session without exposing a JWT", async ({
	office,
	page,
}) => {
	const { human, member, token } = await fixture(office);
	const started = Date.now() / 1000;
	const response = await page.request.post(`${office.url}/auth/rotate-key`, {
		headers: { Authorization: `Bearer ${token}`, "X-Office-CSRF": "1" },
		data: {},
	});
	expect(response.status()).toBe(200);
	expect(response.headers()["cache-control"]).toContain("no-store");
	const receipt = await response.json();
	expect(receipt).not.toHaveProperty("token");
	expect(receipt).not.toHaveProperty("accessToken");
	expect(receipt.user).toMatchObject({
		id: member.id,
		kind: "agent",
		role: "admin",
	});
	expect(receipt.key.memberId).toBe(member.id);
	expect(receipt.key.revoked ?? false).toBe(false);
	expect(typeof receipt.secret === "string" && receipt.secret.length > 0).toBe(
		true,
	);
	expect(receipt.expiresAt).toBeGreaterThan(started);
	expect(receipt.expiresAt).toBeLessThanOrEqual(Date.now() / 1000 + 900);
	const cookie = (await page.context().cookies(office.url)).find(
		(item) => item.name === "office_session",
	);
	expect(cookie).toMatchObject({
		httpOnly: true,
		sameSite: "Lax",
		path: "/",
		secure: false,
	});
	expect(cookie?.expires).toBeGreaterThan(started);
	expect(cookie?.expires).toBeLessThanOrEqual(Date.now() / 1000 + 900);
	expect((await office.rpc("GetWorkspace", {}, token)).status()).toBe(401);
	const session = await page.request.get(`${office.url}/auth/session`);
	expect(session.ok()).toBeTruthy();
	expect((await session.json()).user.id).toBe(member.id);
	const saved = await page.request.post(
		`${office.url}/rpc/office.v1.OfficeService/GetWorkspace`,
		{ headers: { "X-Office-CSRF": "1" }, data: {} },
	);
	expect(saved.ok()).toBeTruthy();
	expect((await saved.json()).currentUser.id).toBe(member.id);
	await page.goto("/settings");
	await expect(page.getByText("Your profile", { exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.cookie)).not.toContain(
		"office_session",
	);
	const storage = await page.evaluate(() => [
		...Object.values(localStorage),
		...Object.values(sessionStorage),
	]);
	expect(
		storage.some(
			(value) =>
				value === cookie?.value || value === receipt.secret || value === token,
		),
	).toBe(false);
	const before = await (
		await office.rpc("GetWorkspace", {}, human.token)
	).json();
	const invalid = await page.request.post(`${office.url}/auth/rotate-key`, {
		headers: { Authorization: "Bearer invalid-token", "X-Office-CSRF": "1" },
		data: {},
	});
	expect(invalid.status()).toBe(401);
	expect(invalid.headers()["set-cookie"]).toBeUndefined();
	expect(
		await (await office.rpc("GetWorkspace", {}, human.token)).json(),
	).toEqual(before);
});

test("own-key session rotation preserves CSRF, principal kind and live role checks without writes", async ({
	office,
	page,
}) => {
	const { human, member, token } = await fixture(office, "member");
	const before = await (
		await office.rpc("GetWorkspace", {}, human.token)
	).json();
	const missing = await page.request.post(`${office.url}/auth/rotate-key`, {
		headers: { Authorization: `Bearer ${token}` },
		data: {},
	});
	expect(missing.status()).toBe(403);
	const foreign = await page.request.post(`${office.url}/auth/rotate-key`, {
		headers: {
			Authorization: `Bearer ${token}`,
			"X-Office-CSRF": "1",
			Origin: "https://unrelated.example",
		},
		data: {},
	});
	expect(foreign.status()).toBe(403);
	for (const authorization of [`Bearer ${token}`, `Bearer ${human.token}`]) {
		const denied = await page.request.post(`${office.url}/auth/rotate-key`, {
			headers: { Authorization: authorization, "X-Office-CSRF": "1" },
			data: {},
		});
		expect(denied.status()).toBe(403);
		expect(denied.headers()["set-cookie"]).toBeUndefined();
	}
	const after = await (
		await office.rpc("GetWorkspace", {}, human.token)
	).json();
	expect(after).toEqual(before);
	expect(
		after.members.find((item: { id: string }) => item.id === member.id),
	).toMatchObject({ role: "member" });
});

test("own-key session rotation cannot target another AI member and remains cookie-authenticated for the next rotation", async ({
	office,
	page,
}) => {
	const { human, member, token } = await fixture(office);
	const other = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample unrelated AI",
				kind: "agent",
				role: "member",
				status: "active",
			},
		},
		human.token,
	);
	expect(other.ok()).toBeTruthy();
	const created = await other.json();
	const response = await page.request.post(`${office.url}/auth/rotate-key`, {
		headers: { Authorization: `Bearer ${token}`, "X-Office-CSRF": "1" },
		data: { memberId: created.member.id },
	});
	expect(response.status()).toBe(200);
	expect((await response.json()).key.memberId).toBe(member.id);
	const unrelated = await office.rpc("ExchangeAgentKey", {
		key: created.secret,
	});
	expect(unrelated.ok()).toBeTruthy();
	const again = await page.request.post(`${office.url}/auth/rotate-key`, {
		headers: { "X-Office-CSRF": "1" },
		data: {},
	});
	expect(again.ok()).toBeTruthy();
	expect((await again.json()).key.memberId).toBe(member.id);
});
