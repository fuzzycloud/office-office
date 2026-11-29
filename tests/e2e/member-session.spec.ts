import { browserRpc, expect, test } from "./fixtures";

test("a completed member save cannot reveal its key or close a new session's draft after a delayed workspace refresh", async ({
	page,
	office,
}) => {
	const { token } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample next administrator",
				email: "next-admin@example.test",
				kind: "human",
				role: "admin",
				status: "active",
			},
			password: "next-admin-password-123",
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const nextAdmin = (await created.json()).member;

	// Use real cookie login so another browser tab can change the shared identity.
	await page.goto("/");
	await page
		.getByLabel("Email address", { exact: true })
		.fill("admin@example.test");
	await page
		.getByLabel("Password", { exact: true })
		.fill("e2e-admin-password-123");
	await page.getByRole("button", { name: "Sign in", exact: true }).click();
	await page.getByRole("link", { name: "Team", exact: true }).click();
	await page.getByRole("button", { name: "Add member", exact: true }).click();
	const editor = page.getByRole("dialog", {
		name: "Add team member",
		exact: true,
	});
	await editor.getByLabel("User type", { exact: true }).selectOption("agent");
	await editor
		.getByLabel("Name", { exact: true })
		.fill("Sample delayed provisioned agent");

	let release: () => void = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	let fetched: () => void = () => {};
	const refreshed = new Promise<void>((resolve) => {
		fetched = resolve;
	});
	let secret = "";
	let memberId = "";
	await page.route(
		"**/office.v1.OfficeService/SaveMember",
		async (route) => {
			const response = await route.fetch();
			expect(response.ok()).toBeTruthy();
			const saved = await response.json();
			expect(saved.member).toMatchObject({
				name: "Sample delayed provisioned agent",
				kind: "agent",
			});
			expect(saved.secret).toBeTruthy();
			secret = saved.secret;
			memberId = saved.member.id;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	await page.route(
		"**/office.v1.OfficeService/GetWorkspace",
		async (route) => {
			const response = await route.fetch();
			expect(response.ok()).toBeTruthy();
			const actual = await response.json();
			expect(actual.members).toContainEqual(
				expect.objectContaining({
					id: memberId,
					name: "Sample delayed provisioned agent",
				}),
			);
			fetched();
			await held;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	const other = await page.context().newPage();
	try {
		await editor
			.getByRole("button", { name: "Add team member", exact: true })
			.click();
		await refreshed;
		// The member and key already committed; only the later workspace refresh is held.
		expect(
			(await office.rpc("ExchangeAgentKey", { key: secret })).ok(),
		).toBeTruthy();
		await other.goto(`${office.url}/settings`);
		await other.getByRole("button", { name: "Sign out", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: "Sign in", exact: true }),
		).toBeVisible();
		await other
			.getByLabel("Email address", { exact: true })
			.fill("next-admin@example.test");
		await other
			.getByLabel("Password", { exact: true })
			.fill("next-admin-password-123");
		await other.getByRole("button", { name: "Sign in", exact: true }).click();
		await expect(editor).toBeVisible();
		await expect(editor.getByLabel("Name", { exact: true })).toHaveValue("");
		await editor
			.getByLabel("Name", { exact: true })
			.fill("Sample new session unsaved draft");
		const current = await browserRpc(page, office.url, "GetWorkspace");
		expect(current.ok()).toBeTruthy();
		expect((await current.json()).currentUser.id).toBe(nextAdmin.id);
		const delivered = page.waitForResponse(
			"**/office.v1.OfficeService/GetWorkspace",
		);
		release();
		await (await delivered).finished();
		await page.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
		await expect(editor).toBeVisible();
		await expect(editor.getByLabel("Name", { exact: true })).toHaveValue(
			"Sample new session unsaved draft",
		);
		await expect(
			page.getByRole("dialog", { name: "Copy your new key", exact: true }),
		).toHaveCount(0);
		await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
		const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
		expect(
			saved.members.filter((member: { id: string }) => member.id === memberId),
		).toHaveLength(1);
		expect(
			saved.members.some(
				(member: { name: string }) =>
					member.name === "Sample new session unsaved draft",
			),
		).toBe(false);
	} finally {
		release();
		await other.close();
	}
});
