import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function signIn(page: Page, token: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
}

async function touchTarget(control: Locator) {
	await expect(control).toBeVisible();
	const bounds = await control.boundingBox();
	if (!bounds) throw new Error("Visible control has no layout bounds");
	expect(bounds.width, "Touch target width").toBeGreaterThanOrEqual(44);
	expect(bounds.height, "Touch target height").toBeGreaterThanOrEqual(44);
}

test.describe("Coarse pointer workspace actions", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 640 } });
	test("record close and navigation actions retain both target dimensions", async ({
		office,
		page,
	}) => {
		const { token } = await office.bootstrap(false);
		await signIn(page, token);
		await page.goto("/customers");
		expect(
			await page.evaluate(() => matchMedia("(pointer: coarse)").matches),
		).toBe(true);
		const navigation = page.getByRole("button", {
			name: "Open navigation",
			exact: true,
		});
		await touchTarget(navigation);
		await navigation.click();
		const sheet = page.getByRole("dialog", {
			name: "Workspace navigation",
			exact: true,
		});
		const closeNavigation = sheet.getByRole("button", { name: /close/i });
		await touchTarget(closeNavigation);
		await closeNavigation.click();
		await page
			.getByRole("button", { name: "Add customer", exact: true })
			.click();
		const editor = page.getByRole("dialog", {
			name: "Add customer",
			exact: true,
		});
		await touchTarget(
			editor.getByRole("button", { name: "Close dialog", exact: true }),
		);
		await touchTarget(
			editor.getByRole("button", { name: "Add customer", exact: true }),
		);
		await page.keyboard.press("Escape");
		await expect(editor).toHaveCount(0);
	});
});

test("reduced motion keeps keyboard dismissal and actual dialog transitions bounded", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await signIn(page, token);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto("/customers");
	const opener = page.getByRole("button", {
		name: "Add customer",
		exact: true,
	});
	// Establish the starting control, then exercise the native keyboard action.
	await opener.focus();
	await page.keyboard.press("Enter");
	const editor = page.getByRole("dialog", {
		name: "Add customer",
		exact: true,
	});
	await expect(editor).toBeVisible();
	const styles = await editor.evaluate((node) => {
		const style = getComputedStyle(node);
		const seconds = (value: string) =>
			value
				.split(",")
				.map(
					(part) =>
						Number.parseFloat(part) * (part.trim().endsWith("ms") ? 0.001 : 1),
				);
		return {
			reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
			transition: seconds(style.transitionDuration),
			animation: seconds(style.animationDuration),
			scroll: style.scrollBehavior,
		};
	});
	expect(styles.reduced).toBe(true);
	for (const duration of [...styles.transition, ...styles.animation])
		expect(duration).toBeLessThanOrEqual(0.00001);
	expect(styles.scroll).toBe("auto");
	await page.keyboard.press("Escape");
	await expect(editor).toHaveCount(0);
	await expect(opener).toBeFocused();
});
