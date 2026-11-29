import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

async function signIn(page: Page, token: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
}
async function customer(
	office: Office,
	token: string,
	company: string,
	status = "active",
	ownerId = "",
) {
	const response = await office.rpc(
		"SaveCustomer",
		{
			customer: {
				name: `${company} contact`,
				company,
				email: "sample-contact@example.test",
				status,
				ownerId,
				notes: "Sample customer context for real workflow checks.",
			},
		},
		token,
	);
	expect(response.ok()).toBeTruthy();
	return (await response.json()).customer;
}
async function search(page: Page, expected: Record<string, string>) {
	await expect
		.poll(() => {
			const params = new URL(page.url()).searchParams;
			return Object.fromEntries(
				Object.keys(expected).map((key) => [key, params.get(key) ?? ""]),
			);
		})
		.toEqual(expected);
}

test("editing a lead customer keeps its supported status visible and selectable", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await customer(office, token, "Sample lead company", "lead");
	await signIn(page, token);
	await page.goto("/customers");
	await page
		.getByRole("article")
		.filter({ hasText: "Sample lead company" })
		.getByRole("button", { name: "Edit details", exact: true })
		.click();
	const editor = page.getByRole("dialog", {
		name: "Edit customer",
		exact: true,
	});
	await expect(editor.getByLabel("Status", { exact: true })).toHaveValue(
		"lead",
	);
	await editor.getByLabel("Status", { exact: true }).selectOption("active");
	await editor.getByLabel("Status", { exact: true }).selectOption("lead");
});

test("customer filters, selected context and associated projects survive reload and history", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const first = await customer(
		office,
		token,
		"Sample North Studio",
		"lead",
		user.id,
	);
	await customer(office, token, "Sample South Studio", "active", user.id);
	const created = await office.rpc(
		"SaveProject",
		{
			project: {
				name: "Sample customer project",
				summary: "Sample associated work",
				customerId: first.id,
				ownerId: user.id,
				status: "active",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const project = (await created.json()).project;
	await signIn(page, token);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.goto("/customers");
	await page.getByLabel("Search customers", { exact: true }).fill("North");
	await search(page, { q: "North" });
	await page
		.getByLabel("Customer status", { exact: true })
		.selectOption("lead");
	await page
		.getByLabel("Customer owner", { exact: true })
		.selectOption(user.id);
	await page
		.getByRole("button", {
			name: "Open customer: Sample North Studio",
			exact: true,
		})
		.click();
	await search(page, {
		q: "North",
		status: "lead",
		owner: user.id,
		sourceKind: "customer",
		sourceId: first.id,
	});
	const detail = page.getByRole("article", {
		name: "Sample North Studio",
		exact: true,
	});
	await expect(detail).toContainText(first.notes);
	await expect(
		detail.getByRole("link", { name: project.name, exact: true }),
	).toHaveAttribute("href", new RegExp(project.id));
	await expect(
		page.getByRole("button", {
			name: "Open customer: Sample South Studio",
			exact: true,
		}),
	).toHaveCount(0);
	await page.reload();
	await expect(detail).toBeVisible();
	await expect(
		page.getByLabel("Search customers", { exact: true }),
	).toHaveValue("North");
	await detail
		.getByRole("button", { name: "Close customer details", exact: true })
		.click();
	await search(page, {
		q: "North",
		status: "lead",
		owner: user.id,
		sourceId: "",
	});
	await page.goBack();
	await expect(detail).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(
		page.getByRole("dialog", { name: "Sample North Studio", exact: true }),
	).toHaveAttribute("aria-modal", "true");
	await expect
		.poll(() =>
			page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
		)
		.toBe(true);
});

test("missing customer context offers recovery without opening another record or clearing filters", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await customer(office, token, "Sample visible company", "lead");
	await signIn(page, token);
	await page.goto(
		"/customers?q=visible&status=lead&sourceKind=customer&sourceId=missing-customer",
	);
	await expect(page.getByRole("alert")).toContainText(
		/customer (unavailable|not found)/i,
	);
	await expect(page.getByRole("dialog")).toHaveCount(0);
	await page
		.getByRole("button", { name: "Clear customer link", exact: true })
		.click();
	await search(page, {
		q: "visible",
		status: "lead",
		sourceKind: "",
		sourceId: "",
	});
	await expect(
		page.getByRole("button", {
			name: "Open customer: Sample visible company",
			exact: true,
		}),
	).toBeVisible();
});

test("closing a customer hidden by filters returns focus to its search field", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await customer(office, token, "Sample focus company");
	await signIn(page, token);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.goto("/customers");
	await page
		.getByRole("button", {
			name: "Open customer: Sample focus company",
			exact: true,
		})
		.click();
	const searchField = page.getByLabel("Search customers", { exact: true });
	await searchField.fill("No matching customers");
	await expect(
		page.getByRole("button", {
			name: "Open customer: Sample focus company",
			exact: true,
		}),
	).toHaveCount(0);
	await page
		.getByRole("button", { name: "Close customer details", exact: true })
		.click();
	await expect(searchField).toBeFocused();
});

test("a saved customer cannot override browser navigation made while refresh was pending", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const first = await customer(office, token, "Sample original customer");
	await signIn(page, token);
	const original = `/customers?q=original&sourceKind=customer&sourceId=${first.id}`;
	await page.goto(original);
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	const editor = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await editor
		.getByLabel("Contact name", { exact: true })
		.fill("Sample saved during navigation");
	await editor
		.getByLabel("Company", { exact: true })
		.fill("Sample newly saved company");
	let release!: () => void;
	let markRefetch!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	const refetch = new Promise<void>((resolve) => {
		markRefetch = resolve;
	});
	await page.route("**/GetWorkspace", async (route) => {
		const response = await route.fetch();
		markRefetch();
		await held;
		await route.fulfill({ response });
	});
	try {
		await editor
			.getByRole("button", { name: "Add customer", exact: true })
			.click();
		await refetch;
		await page.goBack();
		await expect(page).toHaveURL(`${office.url}${original}`);
	} finally {
		release();
	}
	await expect(
		page.getByRole("article", { name: first.company, exact: true }),
	).toBeVisible();
	await expect(editor).toHaveCount(0);
	await expect(page).toHaveURL(`${office.url}${original}`);
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		after.customers.filter(
			(record: { company: string }) =>
				record.company === "Sample newly saved company",
		),
	).toHaveLength(1);
});

test("customer creation cancellation preserves context and saving reveals the actual new record", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const first = await customer(office, token, "Sample filtered lead", "lead");
	await signIn(page, token);
	await page.goto(
		`/customers?q=filtered&status=lead&sourceKind=customer&sourceId=${first.id}`,
	);
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	await search(page, {
		q: "filtered",
		status: "lead",
		sourceId: first.id,
		create: "customer",
	});
	let editor = page.getByRole("dialog", { name: "Add customer", exact: true });
	await editor
		.getByRole("button", { name: "Close dialog", exact: true })
		.click();
	await search(page, {
		q: "filtered",
		status: "lead",
		sourceId: first.id,
		create: "",
	});
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	editor = page.getByRole("dialog", { name: "Add customer", exact: true });
	await editor
		.getByLabel("Contact name", { exact: true })
		.fill("Sample saved contact");
	await editor
		.getByLabel("Company", { exact: true })
		.fill("Sample new active company");
	await editor.getByLabel("Status", { exact: true }).selectOption("active");
	await editor
		.getByRole("button", { name: "Add customer", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	await expect(
		page.getByRole("article", {
			name: "Sample new active company",
			exact: true,
		}),
	).toBeVisible();
	await expect(
		page.getByRole("button", {
			name: "Open customer: Sample new active company",
			exact: true,
		}),
	).toBeVisible();
	await search(page, { q: "", status: "", create: "", sourceKind: "customer" });
	const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		saved.customers.filter(
			(item: { company: string }) =>
				item.company === "Sample new active company",
		),
	).toHaveLength(1);
});

test("a failed customer save keeps every draft field and retry creates exactly one record", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	await signIn(page, token);
	await page.goto("/customers");
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	const editor = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	const draft = {
		name: "Sample retry contact",
		company: "Sample retry company",
		email: "sample-retry@example.test",
		status: "lead",
		ownerId: user.id,
		notes:
			"Sample preserved customer context.\nSecond line retained after failure.",
	};
	await editor.getByLabel("Contact name", { exact: true }).fill(draft.name);
	await editor.getByLabel("Company", { exact: true }).fill(draft.company);
	await editor.getByLabel("Email", { exact: true }).fill(draft.email);
	await editor.getByLabel("Status", { exact: true }).selectOption(draft.status);
	await editor.getByLabel("Owner", { exact: true }).selectOption(draft.ownerId);
	await editor
		.getByLabel("Notes and context", { exact: true })
		.fill(draft.notes);
	// This single request fails before a backend write; retry uses the real server.
	await page.route(
		"**/office.v1.OfficeService/SaveCustomer",
		(route) =>
			route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({
					code: "unavailable",
					message: "Sample temporary customer save failure",
				}),
			}),
		{ times: 1 },
	);
	await editor
		.getByRole("button", { name: "Add customer", exact: true })
		.click();
	await expect(editor.getByRole("alert")).toContainText(
		"Sample temporary customer save failure",
	);
	for (const [label, value] of [
		["Contact name", draft.name],
		["Company", draft.company],
		["Email", draft.email],
		["Status", draft.status],
		["Owner", draft.ownerId],
		["Notes and context", draft.notes],
	]) {
		await expect(editor.getByLabel(label, { exact: true })).toHaveValue(value);
	}
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(before.customers ?? []).toHaveLength(0);
	const savedResponse = page.waitForResponse(
		"**/office.v1.OfficeService/SaveCustomer",
	);
	await editor
		.getByRole("button", { name: "Add customer", exact: true })
		.click();
	const response = await savedResponse;
	expect(response.ok()).toBeTruthy();
	const { customer: saved } = await response.json();
	expect(saved.id).toBeTruthy();
	expect(saved).toMatchObject(draft);
	await expect(editor).toHaveCount(0);
	await expect(
		page.getByRole("article", { name: draft.company, exact: true }),
	).toBeVisible();
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(after.customers).toHaveLength(1);
	expect(after.customers[0]).toMatchObject({ ...draft, id: saved.id });
});
