// Preparation only. Copy to tests/e2e/auth-workflows.spec.ts on the fresh #21 branch.
// Existing labels below come from App AuthPage/FullError/Shell. The new acceptance
// expectation is freezing every submitted auth field while pending; cookie mechanics stay real.
import type { Page } from "@playwright/test";
import { browserRpc, expect, test } from "./fixtures";

const credentials = {
	email: "admin@example.test",
	password: "e2e-admin-password-123",
};
const csrf = { "X-Office-CSRF": "1" };
async function cookieLogin(page: Page, url: string) {
	const response = await page.request.post(`${url}/auth/login`, {
		data: credentials,
		headers: csrf,
	});
	expect(response.ok()).toBeTruthy();
	expect(await response.json()).not.toHaveProperty("token");
	expect(
		(await page.context().cookies(url)).some(
			(cookie) => cookie.name === "office_session" && cookie.httpOnly,
		),
	).toBe(true);
}

for (const mode of ["setup", "login"] as const) {
	test(`${mode} freezes one pending auth attempt and retains fields after a pre-write failure before real retry`, async ({
		office,
		page,
	}) => {
		if (mode === "login") await office.bootstrap(false);
		const endpoint = mode === "setup" ? "bootstrap" : "login";
		const submitName = mode === "setup" ? "Create workspace" : "Sign in";
		let release!: () => void;
		const delivery = new Promise<void>((resolve) => {
			release = resolve;
		});
		let observed!: () => void;
		const requested = new Promise<void>((resolve) => {
			observed = resolve;
		});
		const payloads: Record<string, unknown>[] = [];
		await page.route(`**/auth/${endpoint}`, async (route) => {
			const request = route.request();
			expect(request.headers()["x-office-csrf"]).toBe("1");
			payloads.push(request.postDataJSON());
			if (payloads.length === 1) {
				observed();
				await delivery;
				// No route.fetch: the rejected first attempt never reaches the server.
				await route.fulfill({
					status: 503,
					contentType: "application/json",
					body: JSON.stringify({
						message: "Sample authentication service temporarily unavailable",
					}),
				});
			} else await route.continue();
		});
		await page.goto("/");
		if (mode === "setup") {
			await page
				.getByLabel("Your name", { exact: true })
				.fill("Sample auth retry admin");
			await page
				.getByLabel("Workspace name", { exact: true })
				.fill("Sample auth retry office");
			await page
				.getByLabel("Confirm password", { exact: true })
				.fill(credentials.password);
			await page
				.getByRole("checkbox", {
					name: "Start with sample office data",
					exact: true,
				})
				.check();
		}
		await page
			.getByLabel("Email address", { exact: true })
			.fill(credentials.email);
		await page
			.getByLabel("Password", { exact: true })
			.fill(credentials.password);
		await page.getByRole("button", { name: submitName, exact: true }).click();
		try {
			await requested;
			for (const name of mode === "setup"
				? [
						"Your name",
						"Workspace name",
						"Email address",
						"Password",
						"Confirm password",
					]
				: ["Email address", "Password"]) {
				await expect(page.getByLabel(name, { exact: true })).toBeDisabled();
			}
			if (mode === "setup")
				await expect(
					page.getByRole("checkbox", {
						name: "Start with sample office data",
						exact: true,
					}),
				).toBeDisabled();
			await expect(
				page.getByRole("button", { name: submitName, exact: true }),
			).toBeDisabled();
			await page.keyboard.press("Enter");
			await page.keyboard.press("Enter");
			expect(payloads).toHaveLength(1);
			expect(
				(await page.context().cookies(office.url)).find(
					(cookie) => cookie.name === "office_session",
				),
			).toBeUndefined();
		} finally {
			release();
		}
		await expect(page.getByRole("alert")).toContainText(
			"Sample authentication service temporarily unavailable",
		);
		await expect(page.getByLabel("Email address", { exact: true })).toHaveValue(
			credentials.email,
		);
		await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
			credentials.password,
		);
		if (mode === "setup") {
			await expect(page.getByLabel("Your name", { exact: true })).toHaveValue(
				"Sample auth retry admin",
			);
			await expect(
				page.getByLabel("Workspace name", { exact: true }),
			).toHaveValue("Sample auth retry office");
			await expect(
				page.getByLabel("Confirm password", { exact: true }),
			).toHaveValue(credentials.password);
			await expect(
				page.getByRole("checkbox", {
					name: "Start with sample office data",
					exact: true,
				}),
			).toBeChecked();
			const setup = await office.rpc("GetSetupStatus");
			expect(setup.ok()).toBeTruthy();
			expect((await setup.json()).needsSetup).toBe(true);
		}
		const retry = page.waitForResponse(`**/auth/${endpoint}`);
		await page.getByRole("button", { name: submitName, exact: true }).click();
		const receipt = await retry;
		expect(receipt.ok()).toBeTruthy();
		expect(await receipt.json()).not.toHaveProperty("token");
		await expect(page.getByRole("link", { name: /^Projects/ })).toBeVisible();
		expect(payloads).toHaveLength(2);
		expect(payloads[1]).toEqual(payloads[0]);
		if (mode === "setup")
			expect(payloads[1]).toMatchObject({ loadDemoData: true });
		const actual = await browserRpc(page, office.url, "GetWorkspace");
		expect(actual.ok()).toBeTruthy();
		const workspace = await actual.json();
		if (mode === "setup") {
			expect(workspace.settings.workspaceName).toBe("Sample auth retry office");
			expect(workspace.projects.length).toBeGreaterThan(0);
		}
		const storage = await page.evaluate(() => ({
			session: Object.values(sessionStorage),
			local: Object.values(localStorage),
		}));
		expect(JSON.stringify(storage)).not.toContain(credentials.password);
	});
}

test("transient cookie recovery failure hides private UI until explicit retry recovers the same requested section", async ({
	office,
	page,
}) => {
	await office.bootstrap(false);
	await cookieLogin(page, office.url);
	let calls = 0;
	await page.route("**/auth/session", async (route) => {
		calls++;
		if (calls === 1)
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({
					message: "Sample session check temporarily unavailable",
				}),
			});
		else await route.continue();
	});
	// New document has the actual HttpOnly cookie but no JS session marker or private cache.
	// Observe intermediate DOM so an auth/setup/workspace flash cannot hide behind final assertions.
	await page.addInitScript(() => {
		const observed: string[] = [];
		Object.defineProperty(window, "__authRecoveryHeadings", {
			value: observed,
		});
		new MutationObserver(() => {
			for (const heading of document.querySelectorAll("h1,h2")) {
				const text = heading.textContent?.trim();
				if (text && !observed.includes(text)) observed.push(text);
			}
		}).observe(document, {
			subtree: true,
			childList: true,
			characterData: true,
		});
	});
	await page.goto("/settings");
	await expect(
		page.getByText(/Sample session check temporarily unavailable/),
	).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Sign in", exact: true }),
	).toHaveCount(0);
	await expect(
		page.getByRole("heading", { name: "Create your office", exact: true }),
	).toHaveCount(0);
	await expect(page.getByText("Your profile", { exact: true })).toHaveCount(0);
	await expect(page.getByRole("link", { name: /^Projects/ })).toHaveCount(0);
	const seen = await page.evaluate(
		() =>
			(window as Window & { __authRecoveryHeadings?: string[] })
				.__authRecoveryHeadings ?? [],
	);
	expect(seen).not.toContain("Sign in");
	expect(seen).not.toContain("Create your office");
	expect(calls).toBe(1);
	await page.getByRole("button", { name: "Try again", exact: true }).click();
	await expect(page.getByText("Your profile", { exact: true })).toBeVisible();
	await expect(page).toHaveURL(/\/settings$/);
	expect(calls).toBe(2);
	expect(
		(await browserRpc(page, office.url, "GetWorkspace")).ok(),
	).toBeTruthy();
	expect(
		await page.evaluate(() => sessionStorage.getItem("office-office-session")),
	).toMatch(/^cookie:/);
});

test("failed cookie logout retains the actual session and explicit retry removes cookie and private UI", async ({
	office,
	page,
}) => {
	await office.bootstrap(false);
	await cookieLogin(page, office.url);
	await page.goto("/settings");
	await expect(page.getByText("Your profile", { exact: true })).toBeVisible();
	let calls = 0;
	await page.route("**/auth/logout", async (route) => {
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		calls++;
		if (calls === 1)
			await route.fulfill({
				status: 503,
				body: "Sample logout failure before cookie removal",
			});
		else await route.continue();
	});
	await page.getByRole("button", { name: "Sign out", exact: true }).click();
	await expect(page.getByRole("alert")).toContainText(
		"Sign out failed (503). Try again.",
	);
	await expect(page.getByText("Your profile", { exact: true })).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Sign in", exact: true }),
	).toHaveCount(0);
	expect(
		(await page.request.get(`${office.url}/auth/session`)).ok(),
	).toBeTruthy();
	expect(
		(await browserRpc(page, office.url, "GetWorkspace")).ok(),
	).toBeTruthy();
	await page.getByRole("button", { name: "Sign out", exact: true }).click();
	await expect(
		page.getByRole("heading", { name: "Sign in", exact: true }),
	).toBeVisible();
	expect(calls).toBe(2);
	expect(
		(await page.context().cookies(office.url)).find(
			(cookie) => cookie.name === "office_session",
		),
	).toBeUndefined();
	expect((await page.request.get(`${office.url}/auth/session`)).status()).toBe(
		401,
	);
	await expect(page.getByText("Your profile", { exact: true })).toHaveCount(0);
	await expect(page.getByRole("link", { name: /^Projects/ })).toHaveCount(0);
	await page.goBack();
	await expect(
		page.getByRole("heading", { name: "Sign in", exact: true }),
	).toBeVisible();
	await expect(page.getByText("Your profile", { exact: true })).toHaveCount(0);
	expect((await browserRpc(page, office.url, "GetWorkspace")).status()).toBe(
		401,
	);
});
