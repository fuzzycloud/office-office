// Preparation only. Copy/adapt to tests/e2e/settings-workflows.spec.ts on issue21's
// fresh branch before running. This temporary file has not been executed.
import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

// EXISTING baseline selectors: Workspace name, Timezone, Save workspace settings,
// Settings native section link, and the canonical roles table caption below.
// PLANNED new selectors: Reload settings, Retry roles, Retry agent keys, plus a
// visible remote-settings-changed notice. Root may adapt copy while retaining the
// actual RPC/identity/draft assertions. Browser Color theme is currently coupled
// to the saved default; these tests intentionally do not freeze that future
// independent browser preference as though it were a shared settings field.

async function ok(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(response.ok(), `${method} succeeds through real RPC`).toBeTruthy();
	return response.json();
}
async function enter(page: Page, token: string, path = "/settings") {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(path);
}
function settingsForm(page: Page) {
	return page
		.locator("form")
		.filter({ has: page.getByLabel("Workspace name", { exact: true }) });
}
async function refreshSettings(page: Page) {
	// This baseline path actually invalidates GetWorkspace in routes/settings.tsx.
	// If #21 adds Refresh settings, root can replace only this trigger, not the read.
	const read = page.waitForResponse(
		(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
	);
	await page.getByRole("link", { name: "Settings", exact: true }).click();
	return (await (await read).json()).settings;
}

test("settings failure retains its draft and a pending retry freezes fields and guards duplicate submit", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const before = await ok(office, "GetWorkspace", {}, token);
	const requests: Array<{
		settings: {
			workspaceName: string;
			timezone: string;
			defaultTheme?: string;
		};
	}> = [];
	let release!: () => void;
	const delivery = new Promise<void>((resolve) => {
		release = resolve;
	});
	let observed!: () => void;
	const committed = new Promise<void>((resolve) => {
		observed = resolve;
	});
	await page.route("**/office.v1.OfficeService/SaveSettings", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		expect(route.request().headers()["x-office-csrf"]).toBe("1");
		requests.push(route.request().postDataJSON());
		if (requests.length === 1) {
			// This 503 happens before route.fetch: there is deliberately no write.
			await route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample settings write unavailable",
				},
			});
			return;
		}
		const response = await route.fetch();
		expect(response.ok()).toBeTruthy();
		expect((await response.json()).settings).toMatchObject({
			workspaceName: "Sample retained workspace draft",
			timezone: "Asia/Kolkata",
		});
		observed();
		await delivery;
		await route.fulfill({ response });
	});
	await enter(page, token);
	const form = settingsForm(page);
	await form
		.getByLabel("Workspace name", { exact: true })
		.fill("Sample retained workspace draft");
	await form
		.getByLabel("Timezone", { exact: true })
		.selectOption("Asia/Kolkata");
	const save = form.getByRole("button", {
		name: "Save workspace settings",
		exact: true,
	});
	await save.click();
	await expect(
		page
			.getByRole("alert")
			.filter({ hasText: "Sample settings write unavailable" })
			.first(),
	).toBeVisible();
	await expect(form.getByLabel("Workspace name", { exact: true })).toHaveValue(
		"Sample retained workspace draft",
	);
	await expect(form.getByLabel("Timezone", { exact: true })).toHaveValue(
		"Asia/Kolkata",
	);
	expect((await ok(office, "GetWorkspace", {}, token)).settings).toEqual(
		before.settings,
	);
	try {
		// Two native submissions in the same task exercise the synchronous guard,
		// before pending-state rendering alone can disable the button.
		await form.evaluate((node) => {
			const form = node as HTMLFormElement;
			form.requestSubmit();
			form.requestSubmit();
		});
		await committed;
		await expect(
			form.getByLabel("Workspace name", { exact: true }),
		).toBeDisabled();
		await expect(form.getByLabel("Timezone", { exact: true })).toBeDisabled();
		await expect(save).toBeDisabled();
		expect(requests).toHaveLength(2);
		expect(requests[1]).toEqual(requests[0]);
	} finally {
		release();
	}
	await expect(save).toBeEnabled();
	const after = await ok(office, "GetWorkspace", {}, token);
	expect(after.settings).toMatchObject({
		workspaceName: "Sample retained workspace draft",
		timezone: "Asia/Kolkata",
	});
	expect(after.activity).toHaveLength(before.activity.length + 1);
	expect(requests).toHaveLength(2);
});

test("a valid stored timezone outside the short option list stays visible and survives a workspace rename", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const before = await ok(office, "GetWorkspace", {}, token);
	await ok(
		office,
		"SaveSettings",
		{ settings: { ...before.settings, timezone: "Asia/Kathmandu" } },
		token,
	);
	await enter(page, token);
	const form = settingsForm(page);
	const zone = form.getByLabel("Timezone", { exact: true });
	await expect(zone).toHaveValue("Asia/Kathmandu");
	await expect(zone.locator("option:checked")).toHaveText(/Asia\/Kathmandu/);
	await form
		.getByLabel("Workspace name", { exact: true })
		.fill("Sample Kathmandu workspace rename");
	const saved = page.waitForResponse(
		(response) => response.url().endsWith("/SaveSettings") && response.ok(),
	);
	await form
		.getByRole("button", { name: "Save workspace settings", exact: true })
		.click();
	expect((await (await saved).json()).settings).toMatchObject({
		workspaceName: "Sample Kathmandu workspace rename",
		timezone: "Asia/Kathmandu",
	});
	expect((await ok(office, "GetWorkspace", {}, token)).settings).toMatchObject({
		workspaceName: "Sample Kathmandu workspace rename",
		timezone: "Asia/Kathmandu",
	});
});

test("clean settings adopt actual external changes while dirty settings wait for explicit reload", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const before = await ok(office, "GetWorkspace", {}, token);
	let browserWrites = 0;
	page.on("request", (request) => {
		if (request.url().endsWith("/SaveSettings")) browserWrites++;
	});
	await enter(page, token);
	const form = settingsForm(page);
	await expect(form.getByLabel("Workspace name", { exact: true })).toHaveValue(
		before.settings.workspaceName,
	);
	const first = {
		...before.settings,
		workspaceName: "Sample external clean name",
		timezone: "Europe/London",
	};
	await ok(office, "SaveSettings", { settings: first }, token);
	expect(await refreshSettings(page)).toMatchObject(first);
	await expect(form.getByLabel("Workspace name", { exact: true })).toHaveValue(
		first.workspaceName,
	);
	await expect(form.getByLabel("Timezone", { exact: true })).toHaveValue(
		first.timezone,
	);
	await form
		.getByLabel("Workspace name", { exact: true })
		.fill("Sample local unsent settings name");
	const second = {
		...first,
		workspaceName: "Sample external second name",
		timezone: "Asia/Kolkata",
	};
	await ok(office, "SaveSettings", { settings: second }, token);
	expect(await refreshSettings(page)).toMatchObject(second);
	await expect(form.getByLabel("Workspace name", { exact: true })).toHaveValue(
		"Sample local unsent settings name",
	);
	await expect(form.getByLabel("Timezone", { exact: true })).toHaveValue(
		first.timezone,
	);
	// Planned new notice/action; exact copy can change without weakening draft ownership.
	await expect(
		page
			.getByRole("status")
			.filter({ hasText: /settings.*changed/i })
			.first(),
	).toBeVisible();
	await page
		.getByRole("button", { name: "Reload settings", exact: true })
		.click();
	await expect(form.getByLabel("Workspace name", { exact: true })).toHaveValue(
		second.workspaceName,
	);
	await expect(form.getByLabel("Timezone", { exact: true })).toHaveValue(
		second.timezone,
	);
	expect(browserWrites).toBe(0);
	expect((await ok(office, "GetWorkspace", {}, token)).settings).toMatchObject(
		second,
	);
});

test("a Viewer retries a failed roles read and sees only the real canonical read-only matrix", async ({
	office,
	page,
}) => {
	const { token: admin } = await office.bootstrap(false);
	const created = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample settings Viewer",
				email: "sample-settings-viewer21@example.test",
				kind: "human",
				role: "viewer",
				status: "active",
			},
			password: "sample-settings-viewer21-password-123",
		},
		admin,
	);
	const session = await ok(
		office,
		"Login",
		{
			email: created.member.email,
			password: "sample-settings-viewer21-password-123",
		},
		"",
	);
	const current = await ok(office, "GetWorkspace", {}, session.token);
	expect(current.currentUser).toMatchObject({
		id: created.member.id,
		role: "viewer",
	});
	const canonical = await ok(office, "ListRoles", {}, session.token);
	await page.route(
		"**/office.v1.OfficeService/ListRoles",
		async (route) => {
			expect(route.request().headers().authorization).toBe(
				`Bearer ${session.token}`,
			);
			await route.fulfill({
				status: 503,
				json: { code: "unavailable", message: "Sample roles read unavailable" },
			});
		},
		{ times: 1 },
	);
	await enter(page, session.token, "/roles");
	await expect(page.getByRole("alert")).toContainText(
		"Sample roles read unavailable",
	);
	await expect(page.getByRole("table")).toHaveCount(0);
	const recovered = page.waitForResponse(
		(response) => response.url().endsWith("/ListRoles") && response.ok(),
	);
	// Planned new Retry; current baseline has error text without this action.
	await page.getByRole("button", { name: "Retry roles", exact: true }).click();
	expect((await (await recovered).json()).roles).toEqual(canonical.roles);
	const table = page.getByRole("table", {
		name: "Permissions assigned to each fixed role",
		exact: true,
	});
	await expect(table).toBeVisible();
	await expect(table.getByRole("row")).toHaveCount(canonical.roles.length + 1);
	for (const role of canonical.roles as Array<{
		name: string;
		description: string;
		permissions: string[];
	}>) {
		const row = table.getByRole("row").filter({
			has: page.getByRole("rowheader", { name: role.name, exact: true }),
		});
		await expect(row.getByRole("cell").nth(0)).toHaveText(role.description);
		await expect
			.poll(async () =>
				(await row.getByRole("cell").nth(1).innerText())
					.split(/\s+/)
					.filter(Boolean)
					.sort(),
			)
			.toEqual([...role.permissions].sort());
	}
	await expect(
		page.getByRole("button", {
			name: /^(?:Add|Create|Edit|Delete|Save) role/i,
		}),
	).toHaveCount(0);
});

test("an administrator retries agent-key metadata failure without inventing an empty-key state", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const created = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample settings key owner",
				kind: "agent",
				role: "member",
				status: "active",
			},
		},
		token,
	);
	expect(created.agentKey.id).toBeTruthy();
	const actual = await ok(office, "ListAgentKeys", {}, token);
	expect(
		actual.keys.some((key: { id: string }) => key.id === created.agentKey.id),
	).toBe(true);
	await page.route(
		"**/office.v1.OfficeService/ListAgentKeys",
		async (route) => {
			expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
			await route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample agent key metadata unavailable",
				},
			});
		},
		{ times: 1 },
	);
	await enter(page, token);
	await expect(
		page
			.getByRole("alert")
			.filter({ hasText: "Sample agent key metadata unavailable" }),
	).toBeVisible();
	await expect(
		page.getByText("No agent keys have been created.", { exact: true }),
	).toHaveCount(0);
	const recovered = page.waitForResponse(
		(response) => response.url().endsWith("/ListAgentKeys") && response.ok(),
	);
	// Planned new Retry; preserve the existing source-agent_key identity anchor.
	await page
		.getByRole("button", { name: "Retry agent keys", exact: true })
		.click();
	expect((await (await recovered).json()).keys).toEqual(actual.keys);
	await expect(
		page.locator(`[id="source-agent_key-${created.agentKey.id}"]`),
	).toContainText(created.agentKey.name);
});
