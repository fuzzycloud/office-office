import { expect, test } from "./fixtures";

async function signInWithToken(
	page: import("@playwright/test").Page,
	token: string,
) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
}

test("record dialogs keep keyboard focus inside and return it to the opener", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	await signInWithToken(page, token);
	await page.goto("/customers");
	const opener = page.getByRole("button", {
		name: "Add customer",
		exact: true,
	});
	await opener.click();
	const dialog = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await expect(dialog).toBeVisible();
	await expect
		.poll(() =>
			dialog.evaluate((node) => node.contains(document.activeElement)),
		)
		.toBe(true);
	const count = await dialog
		.locator("button, input, select, textarea, a[href]")
		.count();
	for (let i = 0; i < count + 2; i++) {
		await page.keyboard.press("Tab");
		expect(
			await dialog.evaluate((node) => node.contains(document.activeElement)),
		).toBe(true);
	}
	await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await expect(opener).toBeFocused();
});

test("Escape closes a record dialog without saving and restores focus", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signInWithToken(page, token);
	await page.goto("/customers");
	const opener = page.getByRole("button", {
		name: "Add customer",
		exact: true,
	});
	await opener.click();
	const dialog = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await dialog
		.getByLabel("Contact name", { exact: true })
		.fill("Sample cancelled customer");
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(opener).toBeFocused();
	const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(saved.customers ?? []).toEqual([]);
});

test("record validation identifies and focuses the invalid field without losing other input", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signInWithToken(page, token);
	await page.goto("/customers");
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	const dialog = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	const name = dialog.getByLabel("Contact name", { exact: true });
	await dialog
		.getByLabel("Company", { exact: true })
		.fill("Sample retained context");
	await dialog
		.getByRole("button", { name: "Add customer", exact: true })
		.click();
	await expect(name).toHaveAttribute("aria-invalid", "true");
	await expect(name).toBeFocused();
	await name.fill("Sample corrected customer");
	await dialog
		.getByRole("button", { name: "Add customer", exact: true })
		.click();
	await expect(dialog).toHaveCount(0);
	const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(saved.customers).toContainEqual(
		expect.objectContaining({
			name: "Sample corrected customer",
			company: "Sample retained context",
		}),
	);
});

test("account menu supports arrow navigation and Escape returns focus", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signInWithToken(page, token);
	await page.goto("/");
	const opener = page.getByRole("button", {
		name: "Account menu",
		exact: true,
	});
	await opener.focus();
	await page.keyboard.press("ArrowDown");
	const menu = page.getByRole("menu", { name: "Account menu", exact: true });
	await expect(menu).toBeVisible();
	await expect(
		menu.getByRole("menuitem", { name: "Settings", exact: true }),
	).toBeFocused();
	await page.keyboard.press("ArrowDown");
	await expect(
		menu.getByRole("menuitem", { name: "Sign out", exact: true }),
	).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(menu).toHaveCount(0);
	await expect(opener).toBeFocused();
});

test("social filter tabs have roving keyboard selection", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	await signInWithToken(page, token);
	await page.goto("/social");
	const all = page.getByRole("tab", { name: /^all$/i });
	const draft = page.getByRole("tab", { name: /^draft$/i });
	await all.focus();
	await page.keyboard.press("ArrowRight");
	await expect(draft).toHaveAttribute("aria-selected", "true");
	await expect(draft).toBeFocused();
	await expect(all).toHaveAttribute("tabindex", "-1");
	await page.keyboard.press("Home");
	await expect(all).toHaveAttribute("aria-selected", "true");
	await expect(all).toBeFocused();
});

test("a pending record save blocks close and repeated submission until its real receipt arrives", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signInWithToken(page, token);
	await page.goto("/customers");
	let release: () => void = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	let fetched: () => void = () => {};
	const received = new Promise<void>((resolve) => {
		fetched = resolve;
	});
	await page.route("**/office.v1.OfficeService/SaveCustomer", async (route) => {
		const response = await route.fetch();
		expect(response.ok()).toBeTruthy();
		fetched();
		await held;
		await route.fulfill({ response });
	});
	await page.getByRole("button", { name: "Add customer", exact: true }).click();
	const dialog = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await dialog
		.getByLabel("Contact name", { exact: true })
		.fill("Sample guarded customer");
	await dialog.getByLabel("Company", { exact: true }).fill("Sample company");
	const save = dialog.getByRole("button", {
		name: "Add customer",
		exact: true,
	});
	try {
		await save.click();
		await received;
		await expect(save).toBeDisabled();
		await page.keyboard.press("Escape");
		await expect(dialog).toBeVisible();
		await page.keyboard.press("Enter");
	} finally {
		release();
	}
	await expect(dialog).toHaveCount(0);
	const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		saved.customers.filter(
			(customer: { name: string }) =>
				customer.name === "Sample guarded customer",
		),
	).toHaveLength(1);
});

test("all shipped themes preserve dialog validation, focus and menu surfaces", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signInWithToken(page, token);
	await page.goto("/settings");
	const themeValues = await page
		.getByLabel("Color theme", { exact: true })
		.locator("option")
		.evaluateAll((options) =>
			options.map((option) => (option as HTMLOptionElement).value),
		);
	expect(themeValues).toHaveLength(35);
	for (const theme of themeValues) {
		await test.step(theme, async () => {
			await page.getByLabel("Color theme", { exact: true }).selectOption(theme);
			await page.goto("/customers");
			await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
			await page
				.getByRole("button", { name: "Add customer", exact: true })
				.click();
			const dialog = page.getByRole("dialog", {
				name: "Add customer",
				exact: true,
			});
			await dialog
				.getByRole("button", { name: "Add customer", exact: true })
				.click();
			const name = dialog.getByLabel("Contact name", { exact: true });
			await expect(name).toBeFocused();
			await expect(name).toHaveAccessibleDescription("Add a name.");
			const styles = await name.evaluate((node) => {
				const field = getComputedStyle(node);
				const box = node.closest(".modal-box");
				if (!box) throw new Error("Field must be inside the dialog surface");
				const surface = getComputedStyle(box);
				const probe = document.createElement("span");
				probe.style.color = "var(--color-error)";
				box.append(probe);
				const error = getComputedStyle(probe).color;
				probe.remove();
				return {
					border: field.borderTopColor,
					error,
					outline: field.outlineStyle,
					background: surface.backgroundColor,
					text: surface.color,
					font: field.fontFamily,
				};
			});
			expect(styles.border, theme).toBe(styles.error);
			expect(styles.background, theme).not.toBe(styles.text);
			expect(styles.font).toContain("Noto Sans");
			await page.keyboard.press("Escape");
			await page
				.getByRole("button", { name: "Account menu", exact: true })
				.click();
			const menu = page.getByRole("menu", {
				name: "Account menu",
				exact: true,
			});
			await expect(menu).toBeVisible();
			expect(
				await menu.evaluate((node) => getComputedStyle(node).backgroundColor),
				theme,
			).toBe(styles.background);
			await page.keyboard.press("Escape");
			await page.goto("/settings");
		});
	}
});

test.describe("Touch foundations", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
	test("shared tabs and form fields retain 44px touch targets", async ({
		office,
		page,
	}) => {
		const { token } = await office.bootstrap(true);
		await signInWithToken(page, token);
		await page.goto("/social");
		expect(
			await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
		).toBe(true);
		expect(
			await page
				.getByRole("tab", { name: /^all$/i })
				.evaluate((node) => node.getBoundingClientRect().height),
		).toBeGreaterThanOrEqual(44);
		await page.goto("/customers");
		await page
			.getByRole("button", { name: "Add customer", exact: true })
			.click();
		const dialog = page.getByRole("dialog", {
			name: "Add customer",
			exact: true,
		});
		expect(
			await dialog
				.getByLabel("Contact name", { exact: true })
				.evaluate((node) => node.getBoundingClientRect().height),
		).toBeGreaterThanOrEqual(44);
		await expect(
			dialog.getByRole("button", { name: "Add customer", exact: true }),
		).toBeInViewport();
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	});
});
