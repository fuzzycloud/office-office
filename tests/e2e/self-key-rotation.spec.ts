import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

// The original tests exposed lost self-rotation receipts on real revoked-token
// reads. The selected policy now replaces that credential with an HttpOnly
// session cookie; only the held pre-transition request should still return401.

async function ok(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(
		response.ok(),
		`${method} succeeds through real Office RPC`,
	).toBeTruthy();
	return response.json();
}

async function aiAdmin(office: Office) {
	const human = await office.bootstrap(false);
	const humanWorkspace = await ok(office, "GetWorkspace", {}, human.token);
	expect(humanWorkspace.currentUser).toMatchObject({
		id: human.user.id,
		role: "admin",
		kind: "human",
		status: "active",
	});
	const created = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample own-key AI administrator",
				kind: "agent",
				role: "admin",
				status: "active",
			},
		},
		human.token,
	);
	const session = await ok(
		office,
		"ExchangeAgentKey",
		{ key: created.secret },
		"",
	);
	const workspace = await ok(office, "GetWorkspace", {}, session.token);
	expect(workspace.currentUser).toMatchObject({
		id: created.member.id,
		role: "admin",
		kind: "agent",
	});
	return {
		human,
		member: created.member,
		token: session.token as string,
		workspace,
	};
}

async function enter(page: Page, token: string) {
	await page.addInitScript((value) => {
		if (sessionStorage.getItem("office-e2e-session-initialized")) return;
		sessionStorage.setItem("office-e2e-session-initialized", "1");
		sessionStorage.setItem("office-office-session", value);
	}, token);
	await page.goto("/settings");
	await expect(
		page.getByRole("button", { name: "Rotate key", exact: true }),
	).toHaveCount(1);
}

async function rotateOwn(page: Page, token: string, memberId: string) {
	let secret = "";
	await page.route(
		"**/auth/rotate-key",
		async (route) => {
			expect(
				route.request().headers().authorization === `Bearer ${token}`,
			).toBe(true);
			expect(route.request().method()).toBe("POST");
			expect(route.request().headers()["x-office-csrf"]).toBe("1");
			const response = await route.fetch();
			expect(response.ok()).toBeTruthy();
			const receipt = await response.json();
			expect(receipt.key.memberId).toBe(memberId);
			expect(receipt.user.id).toBe(memberId);
			expect("token" in receipt || "accessToken" in receipt).toBe(false);
			secret = receipt.secret;
			expect(typeof secret === "string" && secret.length > 0).toBe(true);
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	await page.getByRole("button", { name: "Rotate key", exact: true }).click();
	const reveal = page.getByRole("dialog", {
		name: "Copy your new key",
		exact: true,
	});
	await expect(reveal).toBeVisible();
	// Compare booleans so a failure never prints the credential in assertion text.
	expect(
		(await reveal.locator("code").innerText()) === secret,
		"the actual rotation receipt is shown",
	).toBe(true);
	return { secret, reveal };
}

async function expectCookieSession(
	page: Page,
	office: Office,
	memberId: string,
	oldToken: string,
	secret: string,
) {
	const cookie = (await page.context().cookies(office.url)).find(
		(value) => value.name === "office_session",
	);
	expect(
		Boolean(cookie),
		"rotation establishes the browser session cookie",
	).toBe(true);
	if (!cookie) throw new Error("Session cookie is missing");
	expect({
		httpOnly: cookie.httpOnly,
		sameSite: cookie.sameSite,
		path: cookie.path,
	}).toEqual({
		httpOnly: true,
		sameSite: "Lax",
		path: "/",
	});
	const stored = await page.evaluate(() => ({
		marker: sessionStorage.getItem("office-office-session"),
		values: [...Object.values(sessionStorage), ...Object.values(localStorage)],
		cookieVisible: document.cookie.includes("office_session="),
	}));
	expect(stored.marker?.startsWith("cookie:")).toBe(true);
	expect(stored.cookieVisible).toBe(false);
	expect(
		stored.values.some(
			(value) =>
				value.includes(oldToken) ||
				value.includes(cookie.value) ||
				value.includes(secret),
		),
		"browser storage contains neither JWT nor one-time secret",
	).toBe(false);
	const response = await page.request.get(`${office.url}/auth/session`);
	expect(response.status()).toBe(200);
	const session = await response.json();
	expect(session.user.id).toBe(memberId);
	expect("token" in session || "accessToken" in session).toBe(false);
}

test("own AI-key rotation keeps its receipt copyable through the next real protected poll until Done", async ({
	office,
	page,
}) => {
	const { human, member, token, workspace } = await aiAdmin(office);
	// Clock installed before navigation preserves actual network traffic. The
	// source-confirmed inbox query polls ListNotifications every20seconds.
	await page.clock.install({ time: new Date() });
	await enter(page, token);
	const initialInbox = await office.rpc(
		"ListNotifications",
		{ scope: "inbox" },
		token,
	);
	expect(initialInbox.ok()).toBeTruthy();
	const { secret, reveal } = await rotateOwn(page, token, member.id);
	const browserWrites: string[] = [];
	page.on("request", (request) => {
		if (
			/\/office\.v1\.OfficeService\/(?:Save|Create|Update|Delete|Rotate|Revoke)/.test(
				request.url(),
			)
		)
			browserWrites.push(request.url().split("/").at(-1) ?? "");
	});
	const polled = page.waitForResponse(
		(response) =>
			response.url().endsWith("/ListNotifications") &&
			response.status() === 200 &&
			!response.request().headers().authorization,
	);
	await page.clock.pauseAt(new Date(Date.now() + 1000));
	await page.clock.runFor(21_000);
	const actualPoll = await polled;
	expect(actualPoll.status()).toBe(200);
	expect(actualPoll.request().headers().authorization).toBeUndefined();
	await actualPoll.finished();
	await page.clock.resume();
	await expect(reveal).toBeVisible();
	expect(
		(await reveal.locator("code").innerText()) === secret,
		"the fresh-cookie poll preserves the successful one-time receipt",
	).toBe(true);
	await expect(
		reveal.getByRole("button", { name: "Copy key", exact: true }),
	).toBeEnabled();
	await expect(reveal).not.toContainText(
		/sign in again|reauthenticat|authenticate again/i,
	);
	await expectCookieSession(page, office, member.id, token, secret);
	expect(browserWrites).toEqual([]);
	const beforeDeniedWrite = await ok(office, "GetWorkspace", {}, human.token);
	const denied = await office.rpc(
		"SaveSettings",
		{ settings: workspace.settings },
		token,
	);
	expect(
		denied.status(),
		"the rotated-away AI token cannot perform privileged writes",
	).toBe(401);
	expect(await ok(office, "GetWorkspace", {}, human.token)).toEqual(
		beforeDeniedWrite,
	);
	await reveal.getByRole("button", { name: "Done", exact: true }).click();
	await expect(reveal).toHaveCount(0);
	expect(
		(await page.locator("body").innerText()).includes(secret),
		"Done removes the one-time credential from the DOM",
	).toBe(false);
	await page.reload();
	await expect(
		page.getByRole("button", { name: "Rotate key", exact: true }),
	).toHaveCount(1);
	await expectCookieSession(page, office, member.id, token, secret);
	expect((await page.locator("body").innerText()).includes(secret)).toBe(false);
});

test("a pre-rotation workspace request returning an actual late401 cannot erase the own-rotation receipt", async ({
	office,
	page,
}) => {
	const { human, member, token, workspace } = await aiAdmin(office);
	await enter(page, token);
	let release!: () => void;
	const delivery = new Promise<void>((resolve) => {
		release = resolve;
	});
	let observed!: () => void;
	const started = new Promise<void>((resolve) => {
		observed = resolve;
	});
	let complete!: () => void;
	const completed = new Promise<void>((resolve) => {
		complete = resolve;
	});
	let readStarted = false;
	await page.route("**/office.v1.OfficeService/GetWorkspace", async (route) => {
		if (readStarted) {
			await route.continue();
			return;
		}
		readStarted = true;
		expect(route.request().headers().authorization === `Bearer ${token}`).toBe(
			true,
		);
		observed();
		// Hold BEFORE fetching: the real server must evaluate this old token only
		// after own rotation has actually revoked it. Never fabricate a401 response.
		await delivery;
		try {
			const response = await route.fetch();
			expect(response.status()).toBe(401);
			await route.fulfill({ response });
		} finally {
			complete();
		}
	});
	try {
		await page.context().setOffline(true);
		await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
		await page.context().setOffline(false);
		await started;
		const { secret, reveal } = await rotateOwn(page, token, member.id);
		const delivered = page.waitForResponse(
			(response) =>
				response.url().endsWith("/GetWorkspace") && response.status() === 401,
		);
		release();
		await completed;
		await (await delivered).finished();
		await page.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
		await expect(reveal).toBeVisible();
		expect(
			(await reveal.locator("code").innerText()) === secret,
			"the authorized receipt survives the actual late401",
		).toBe(true);
		await expect(
			reveal.getByRole("button", { name: "Copy key", exact: true }),
		).toBeEnabled();
		await expect(reveal).not.toContainText(
			/sign in again|reauthenticat|authenticate again/i,
		);
		await expectCookieSession(page, office, member.id, token, secret);
		const denied = await office.rpc(
			"SaveSettings",
			{ settings: workspace.settings },
			token,
		);
		expect(denied.status()).toBe(401);
		const recovery = await ok(office, "GetWorkspace", {}, human.token);
		expect(recovery.currentUser).toMatchObject({
			id: human.user.id,
			role: "admin",
			kind: "human",
		});
		await reveal.getByRole("button", { name: "Done", exact: true }).click();
		await expect(reveal).toHaveCount(0);
		expect(
			(await page.locator("body").innerText()).includes(secret),
			"Done removes the credential after the stale request",
		).toBe(false);
	} finally {
		release();
		if (readStarted) await completed;
		await page.context().setOffline(false);
	}
});

// TEST-FIRST: the successful credential transition and its receipt must not be
// discarded merely because the subsequent, separately fallible workspace read fails.
test("own rotation receipt survives the next fresh workspace read failing503 and explicit refresh recovers", async ({
	office,
	page,
}) => {
	const { member, token } = await aiAdmin(office);
	await enter(page, token);
	let setupReloaded = false;
	await page.route(
		"**/office.v1.OfficeService/GetSetupStatus",
		async (route) => {
			setupReloaded = true;
			// Public setup metadata is unchanged by a same-member key transition.
			// Losing that cached result must not hide a committed one-time receipt.
			await route.abort("failed");
		},
	);
	let failedRead = false;
	await page.route(
		"**/office.v1.OfficeService/GetWorkspace",
		async (route) => {
			expect(route.request().headers().authorization).toBeUndefined();
			// Fetch the real, newly cookie-authenticated response before injecting the
			// one-shot transport failure. No workspace or member data is fabricated.
			const response = await route.fetch();
			expect(response.status()).toBe(200);
			const actual = await response.json();
			expect(actual.currentUser.id).toBe(member.id);
			failedRead = true;
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({
					code: "unavailable",
					message: "Sample workspace read unavailable",
				}),
			});
		},
		{ times: 1 },
	);
	const { secret, reveal } = await rotateOwn(page, token, member.id);
	expect(setupReloaded, "self-rotation retains public setup metadata").toBe(
		false,
	);
	await expect.poll(() => failedRead).toBe(true);
	await expectCookieSession(page, office, member.id, token, secret);
	await expect(
		reveal.getByRole("button", { name: "Copy key", exact: true }),
	).toBeEnabled();
	expect((await reveal.locator("code").innerText()) === secret).toBe(true);
	await reveal.getByRole("button", { name: "Done", exact: true }).click();
	await expect(reveal).toHaveCount(0);
	const refreshed = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetWorkspace") &&
			response.status() === 200 &&
			!response.request().headers().authorization,
	);
	await page
		.getByRole("button", { name: "Refresh workspace", exact: true })
		.click();
	const fresh = await (await refreshed).json();
	expect(fresh.currentUser.id).toBe(member.id);
	await expect(
		page.getByRole("button", { name: "Save workspace settings", exact: true }),
	).toBeEnabled();
	expect((await page.locator("body").innerText()).includes(secret)).toBe(false);
	await expectCookieSession(page, office, member.id, token, secret);
});

// TEST-FIRST: unrelated profile-picker observers must not send the revoked
// credential while rotation has committed but its response headers are withheld.
test("reconnect during committed own rotation sends no old-Bearer profile reads and preserves the receipt", async ({
	office,
	page,
}) => {
	const { member, token } = await aiAdmin(office);
	const profileRead = page.waitForResponse(
		(response) =>
			response.url().endsWith("/ListFiles") && response.status() === 200,
	);
	await enter(page, token);
	await (await profileRead).finished();
	let release!: () => void;
	const delivery = new Promise<void>((resolve) => {
		release = resolve;
	});
	let committed!: () => void;
	const actualCommit = new Promise<void>((resolve) => {
		committed = resolve;
	});
	let completed!: () => void;
	const routeDone = new Promise<void>((resolve) => {
		completed = resolve;
	});
	let secret = "";
	let rotationStarted = false;
	let rotationEntered = false;
	const oldReads: string[] = [];
	page.on("request", (request) => {
		if (
			rotationStarted &&
			request.url().includes("/office.v1.OfficeService/") &&
			request.headers().authorization === `Bearer ${token}`
		)
			oldReads.push(request.url().split("/").at(-1) ?? "");
	});
	await page.route(
		"**/auth/rotate-key",
		async (route) => {
			rotationEntered = true;
			try {
				expect(
					route.request().headers().authorization === `Bearer ${token}`,
				).toBe(true);
				const response = await route.fetch();
				expect(response.status()).toBe(200);
				const receipt = await response.json();
				expect(receipt.user.id).toBe(member.id);
				expect(receipt.key.memberId).toBe(member.id);
				secret = receipt.secret;
				expect(typeof secret === "string" && secret.length > 0).toBe(true);
				rotationStarted = true;
				committed();
				await delivery;
				await route.fulfill({ response });
			} finally {
				completed();
			}
		},
		{ times: 1 },
	);
	try {
		await page.getByRole("button", { name: "Rotate key", exact: true }).click();
		await actualCommit;
		await page.context().setOffline(true);
		await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
		await page.context().setOffline(false);
		await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
		// Bound the observation window while headers remain held. Reconnect starts
		// stale profile-picker refetches immediately; allow their real network turn.
		await page.waitForTimeout(500);
		expect(
			oldReads,
			"no protected observer uses the rotated-away credential during transition",
		).toEqual([]);
		release();
		await routeDone;
		const reveal = page.getByRole("dialog", {
			name: "Copy your new key",
			exact: true,
		});
		await expect(reveal).toBeVisible();
		expect((await reveal.locator("code").innerText()) === secret).toBe(true);
		await expectCookieSession(page, office, member.id, token, secret);
		await reveal.getByRole("button", { name: "Done", exact: true }).click();
		await expect(reveal).toHaveCount(0);
		expect((await page.locator("body").innerText()).includes(secret)).toBe(
			false,
		);
	} finally {
		release();
		if (rotationEntered) await routeDone;
		await page.context().setOffline(false);
	}
});
