// Preparation only: copy/adapt to tests/e2e/key-role-boundary.spec.ts on #21.
// Not executed. RPC identities, key rotation and role change are real; the route
// only delays delivery of an actual committed rotation receipt.
import { expect, type Office, test } from "./fixtures";

async function ok(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(
		response.ok(),
		`${method} succeeds through the actual Office RPC`,
	).toBeTruthy();
	return response.json();
}

test("a delayed rotation receipt is suppressed after the same human administrator loses administration", async ({
	office,
	page,
}) => {
	const browserAdmin = await office.bootstrap(false);
	// Create and authenticate a second password-backed HUMAN administrator first.
	// An AI administrator would not satisfy the server's recovery invariant.
	const recovery = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample recovery administrator",
				email: "sample-key-boundary-recovery21@example.test",
				kind: "human",
				role: "admin",
				status: "active",
			},
			password: "sample-key-boundary-recovery21-password-123",
		},
		browserAdmin.token,
	);
	const recoverySession = await ok(
		office,
		"Login",
		{
			email: recovery.member.email,
			password: "sample-key-boundary-recovery21-password-123",
		},
		"",
	);
	const recovered = await ok(office, "GetWorkspace", {}, recoverySession.token);
	expect(recovered.currentUser).toMatchObject({
		id: recovery.member.id,
		kind: "human",
		role: "admin",
		status: "active",
	});
	const target = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample other AI key owner",
				kind: "agent",
				role: "member",
				status: "active",
			},
		},
		recoverySession.token,
	);
	expect(target.member.id).not.toBe(browserAdmin.user.id);
	const originalMember = (
		await ok(
			office,
			"GetMember",
			{ id: browserAdmin.user.id },
			recoverySession.token,
		)
	).member;
	await page.addInitScript(
		(token) => sessionStorage.setItem("office-office-session", token),
		browserAdmin.token,
	);
	await page.goto("/settings");
	await expect(
		page.getByRole("heading", { name: "AI access keys", exact: true }),
	).toBeVisible();
	// Exactly one AI user exists; this existing baseline action unambiguously
	// targets the OTHER AI member, never the current human administrator.
	const rotate = page.getByRole("button", { name: "Rotate key", exact: true });
	await expect(rotate).toHaveCount(1);
	let release!: () => void;
	const delivery = new Promise<void>((resolve) => {
		release = resolve;
	});
	let observed!: () => void;
	const committed = new Promise<void>((resolve) => {
		observed = resolve;
	});
	// The secret remains test-local. Never print, attach, persist, or put it in a URL.
	let delayedSecret = "";
	await page.route(
		"**/office.v1.OfficeService/RotateAgentKey",
		async (route) => {
			expect(route.request().headers().authorization).toBe(
				`Bearer ${browserAdmin.token}`,
			);
			expect(route.request().postDataJSON()).toEqual({
				memberId: target.member.id,
			});
			const response = await route.fetch();
			expect(
				response.ok(),
				"rotation commits before the role changes",
			).toBeTruthy();
			const receipt = await response.json();
			expect(receipt.key.memberId).toBe(target.member.id);
			delayedSecret = receipt.secret;
			expect(
				typeof delayedSecret === "string" && delayedSecret.length > 0,
			).toBe(true);
			observed();
			await delivery;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	try {
		await rotate.click();
		await committed;
		const demoted = await ok(
			office,
			"SaveMember",
			{
				member: { ...originalMember, role: "manager" },
			},
			recoverySession.token,
		);
		expect(demoted.member).toMatchObject({
			id: browserAdmin.user.id,
			kind: "human",
			role: "manager",
			status: "active",
		});
		// Query-core's reconnect observer refreshes the active real workspace read;
		// unlike focus, reconnect is enabled by the current application policy.
		await page.context().setOffline(true);
		await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
		const managerRead = page.waitForResponse(
			(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
		);
		await page.context().setOffline(false);
		const refreshed = await managerRead;
		expect((await refreshed.json()).currentUser).toMatchObject({
			id: browserAdmin.user.id,
			kind: "human",
			role: "manager",
		});
		await expect(
			page.getByRole("heading", { name: "AI access keys", exact: true }),
		).toHaveCount(0);
		await expect(
			page.getByRole("button", {
				name: /^(?:Rotate key|Revoke)$/,
			}),
		).toHaveCount(0);
		await expect(page.locator('[id^="source-agent_key-"]')).toHaveCount(0);
		const delivered = page.waitForResponse(
			"**/office.v1.OfficeService/RotateAgentKey",
		);
		release();
		expect((await delivered).ok()).toBeTruthy();
		await page.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
		await expect(
			page.getByRole("dialog", { name: "Copy your new key", exact: true }),
		).toHaveCount(0);
		// Boolean assertion avoids printing a credential in a failing locator/error.
		expect(
			(await page.locator("body").innerText()).includes(delayedSecret),
			"the delayed secret is absent from the current Manager DOM",
		).toBe(false);
		await expect(
			page.getByRole("heading", { name: "AI access keys", exact: true }),
		).toHaveCount(0);
		await expect(
			page.getByRole("button", {
				name: /^(?:Rotate key|Revoke)$/,
			}),
		).toHaveCount(0);
		await expect(page.locator('[id^="source-agent_key-"]')).toHaveCount(0);
		const stillManager = await ok(
			office,
			"GetWorkspace",
			{},
			browserAdmin.token,
		);
		expect(stillManager.currentUser).toMatchObject({
			id: browserAdmin.user.id,
			role: "manager",
		});
	} finally {
		release();
		await page.context().setOffline(false);
		delayedSecret = "";
	}
});
