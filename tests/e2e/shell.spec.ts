import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function signIn(page: Page, token: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
}

test("workspace navigation uses native links, an active section and compact desktop geometry", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	await signIn(page, token);
	await page.goto("/customers");
	const nav = page.getByRole("navigation", { name: "Workspace", exact: true });
	const customers = nav.getByRole("link", { name: "Customers", exact: true });
	await expect(customers).toHaveAttribute("href", "/customers");
	await expect(customers).toHaveAttribute("aria-current", "page");
	await expect(
		nav.getByRole("link", { name: "Home", exact: true }),
	).toHaveAttribute("href", "/");
	const sidebar = page.getByRole("complementary", {
		name: "Workspace sidebar",
		exact: true,
	});
	expect(
		await sidebar.evaluate((node) => node.getBoundingClientRect().width),
	).toBe(224);
	expect(
		await page
			.getByRole("banner")
			.evaluate((node) => node.getBoundingClientRect().height),
	).toBe(48);
	await expect(
		page.getByRole("heading", { name: "Customers", exact: true }),
	).toHaveCount(1);
	await page.getByRole("link", { name: "Settings", exact: true }).click();
	await expect(page).toHaveURL(`${office.url}/settings`);
	await page
		.getByRole("link", { name: "Roles & permissions", exact: true })
		.click();
	await expect(page).toHaveURL(`${office.url}/roles`);
});

test("mobile navigation opens with the keyboard, closes on Escape and follows a native link", async ({
	office,
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const { token } = await office.bootstrap(false);
	await signIn(page, token);
	await page.goto("/");
	const opener = page.getByRole("button", {
		name: "Open navigation",
		exact: true,
	});
	await opener.focus();
	await page.keyboard.press("Enter");
	const sheet = page.getByRole("dialog", {
		name: "Workspace navigation",
		exact: true,
	});
	await expect(sheet).toBeVisible();
	await expect
		.poll(() => sheet.evaluate((node) => node.contains(document.activeElement)))
		.toBe(true);
	for (let i = 0; i < 14; i++) {
		await page.keyboard.press("Tab");
		expect(
			await sheet.evaluate((node) => node.contains(document.activeElement)),
		).toBe(true);
	}
	await page.keyboard.press("Escape");
	await expect(sheet).toHaveCount(0);
	await expect(opener).toBeFocused();
	await page.keyboard.press("Enter");
	await sheet.getByRole("link", { name: "Customers", exact: true }).focus();
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(`${office.url}/customers`);
	await expect(sheet).toHaveCount(0);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});

test("command search navigates and opens an authorized create flow that saves a real customer", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signIn(page, token);
	await page.goto("/");
	const opener = page.getByRole("button", {
		name: "Open commands",
		exact: true,
	});
	await opener.focus();
	await page.keyboard.press("ControlOrMeta+k");
	const commands = page.getByRole("dialog", {
		name: "Workspace commands",
		exact: true,
	});
	const search = commands.getByRole("combobox", {
		name: "Search commands",
		exact: true,
	});
	await expect(search).toBeFocused();
	await search.fill("Go to Projects");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(`${office.url}/projects`);
	await expect(commands).toHaveCount(0);
	await opener.click();
	await search.fill("Add customer");
	await commands
		.getByRole("option", { name: "Add customer", exact: true })
		.click();
	const editor = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await expect(editor).toBeVisible();
	await expect(commands).toHaveCount(0);
	await editor
		.getByLabel("Contact name", { exact: true })
		.fill("Sample command customer");
	await editor
		.getByLabel("Company", { exact: true })
		.fill("Sample command company");
	await editor
		.getByRole("button", { name: "Add customer", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(saved.customers).toContainEqual(
		expect.objectContaining({
			name: "Sample command customer",
			company: "Sample command company",
		}),
	);
});

test("command dismissal preserves a section filter and shortcuts do not interrupt editing or another modal", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	await signIn(page, token);
	await page.goto("/customers");
	const filter = page.getByRole("searchbox", {
		name: "Search customers",
		exact: true,
	});
	await filter.fill("Sample");
	await page.keyboard.press("ControlOrMeta+k");
	const commands = page.getByRole("dialog", {
		name: "Workspace commands",
		exact: true,
	});
	await expect(commands).toHaveCount(0);
	const opener = page.getByRole("button", {
		name: "Open commands",
		exact: true,
	});
	await opener.focus();
	await opener.evaluate((node) =>
		node.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "k",
				ctrlKey: true,
				isComposing: true,
				bubbles: true,
				cancelable: true,
			}),
		),
	);
	await expect(commands).toHaveCount(0);
	await opener.click();
	await commands
		.getByRole("combobox", { name: "Search commands", exact: true })
		.fill("no-such-command");
	await expect(
		commands.getByText("No matching commands", { exact: true }),
	).toBeVisible();
	await page.keyboard.press("Enter");
	await expect(commands).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(opener).toBeFocused();
	await expect(filter).toHaveValue("Sample");
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	const editor = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await editor
		.getByLabel("Contact name", { exact: true })
		.fill("Sample retained draft");
	await page.keyboard.press("ControlOrMeta+k");
	await expect(commands).toHaveCount(0);
	await expect(editor.getByLabel("Contact name", { exact: true })).toHaveValue(
		"Sample retained draft",
	);
});

test("viewer commands expose permitted navigation and omit admin and write actions", async ({
	office,
	page,
}) => {
	const { token: admin } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample viewer",
				kind: "agent",
				role: "viewer",
				status: "active",
			},
		},
		admin,
	);
	expect(created.ok()).toBeTruthy();
	const { secret } = await created.json();
	const exchange = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchange.ok()).toBeTruthy();
	const { token } = await exchange.json();
	await signIn(page, token);
	await page.goto("/");
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.click();
	const commands = page.getByRole("dialog", {
		name: "Workspace commands",
		exact: true,
	});
	await expect(
		commands.getByRole("option", { name: "Go to Customers", exact: true }),
	).toBeVisible();
	await expect(
		commands.getByRole("option", { name: "Go to Team", exact: true }),
	).toBeVisible();
	await expect(
		commands.getByRole("option", { name: /^(Add|Compose) / }),
	).toHaveCount(0);
	const rejected = await office.rpc(
		"SaveCustomer",
		{
			customer: {
				name: "Sample forbidden customer",
				company: "Sample company",
				status: "active",
			},
		},
		token,
	);
	expect(rejected.status()).toBe(403);
});

test("shell navigation and command dismissal preserve an exact report source and reading position", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveReport",
		{
			report: {
				title: "Sample historical report",
				kind: "research",
				status: "draft",
				body:
					"# Sample original evidence\n\n" +
					Array.from(
						{ length: 40 },
						(_, index) =>
							`Sample paragraph ${index}: original historical evidence.`,
					).join("\n\n"),
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { report } = await created.json();
	const updated = await office.rpc(
		"SaveReport",
		{
			report: { ...report, body: "Sample newer evidence" },
			expectedRevision: report.revision,
		},
		token,
	);
	expect(updated.ok()).toBeTruthy();
	await signIn(page, token);
	const source = `${office.url}/reports?sourceKind=report&sourceId=${report.id}&revision=${report.revision}`;
	await page.goto(source);
	const reader = page.locator(".report-reader");
	await expect(
		reader.getByText("Sample paragraph 0: original historical evidence.", {
			exact: true,
		}),
	).toBeVisible();
	const navigation = page.getByRole("navigation", {
		name: "Workspace",
		exact: true,
	});
	await navigation.getByRole("link", { name: "Reports", exact: true }).click();
	await expect(page).toHaveURL(source);
	await page.evaluate(() => window.scrollTo(0, 400));
	const before = await page.evaluate(() => scrollY);
	expect(before).toBeGreaterThan(0);
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.click();
	await page.keyboard.press("Escape");
	expect(await page.evaluate(() => scrollY)).toBe(before);
	await expect(page).toHaveURL(source);
	await expect(
		reader.getByText("Sample newer evidence", { exact: true }),
	).toHaveCount(0);
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.click();
	const commands = page.getByRole("dialog", {
		name: "Workspace commands",
		exact: true,
	});
	await commands
		.getByRole("combobox", { name: "Search commands", exact: true })
		.fill("Go to Reports");
	await page.keyboard.press("Enter");
	await expect(page).toHaveURL(source);
	await expect(
		reader.getByText("Sample paragraph 0: original historical evidence.", {
			exact: true,
		}),
	).toBeVisible();
	await navigation
		.getByRole("link", { name: "Customers", exact: true })
		.click();
	await page.goBack();
	await expect(page).toHaveURL(source);
	await expect(
		reader.getByText("Sample paragraph 0: original historical evidence.", {
			exact: true,
		}),
	).toBeVisible();
	await page.reload();
	await expect(page).toHaveURL(source);
	await expect(
		reader.getByText("Sample paragraph 0: original historical evidence.", {
			exact: true,
		}),
	).toBeVisible();
	await expect(
		reader.getByText("Sample newer evidence", { exact: true }),
	).toHaveCount(0);
});

test.describe("Touch shell", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
	test("navigation sheet close and sign-out targets are 44px in both dimensions", async ({
		office,
		page,
	}) => {
		const { token } = await office.bootstrap(false);
		await signIn(page, token);
		await page.goto("/");
		await page
			.getByRole("button", { name: "Open navigation", exact: true })
			.click();
		const sheet = page.getByRole("dialog", {
			name: "Workspace navigation",
			exact: true,
		});
		for (const name of ["Close navigation", "Sign out"]) {
			const size = await sheet
				.getByRole("button", { name, exact: true })
				.evaluate((node) => ({
					width: node.getBoundingClientRect().width,
					height: node.getBoundingClientRect().height,
				}));
			expect(size.width, name).toBeGreaterThanOrEqual(44);
			expect(size.height, name).toBeGreaterThanOrEqual(44);
		}
	});
});
