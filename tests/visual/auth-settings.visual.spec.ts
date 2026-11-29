import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, type Office, test } from "../e2e/fixtures";

const instant = "2030-01-15T09:00:00Z";
const fontCss =
	[400, 600, 700]
		.map(
			(weight) =>
				`@font-face{font-family:OfficeVisual;src:url('/visual-font-${weight}.woff2') format('woff2');font-weight:${weight};font-style:normal;font-display:block;}`,
		)
		.join("") +
	"html,body,button,input,select,textarea{font-family:OfficeVisual,sans-serif!important}";

async function installFonts(page: Page) {
	await page.route("**/visual-font-*.woff2", async (route) => {
		const weight =
			/visual-font-(\d+)/.exec(route.request().url())?.[1] || "400";
		await route.fulfill({
			contentType: "font/woff2",
			body: await readFile(
				resolve(
					__dirname,
					`../../node_modules/@fontsource/noto-sans/files/noto-sans-latin-${weight}-normal.woff2`,
				),
			),
		});
	});
}

async function rpc(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(response.ok(), `${method} sample fixture succeeds`).toBeTruthy();
	return response.json();
}

async function ready(page: Page, heading: string) {
	await expect(
		page.getByRole("heading", { name: heading, exact: true }),
	).toBeVisible();
	await page.addStyleTag({ content: fontCss });
	await page.evaluate(async () => {
		await document.fonts.load("400 16px OfficeVisual");
		await document.fonts.load("600 16px OfficeVisual");
		await document.fonts.load("700 16px OfficeVisual");
		await document.fonts.ready;
	});
	await page.mouse.move(0, 0);
}

test("Authentication setup and login remain visually legible", async ({
	office,
	page,
}, testInfo) => {
	const theme = testInfo.project.name.startsWith("dark") ? "dark" : "light";
	await page.clock.setFixedTime(new Date(instant));
	await installFonts(page);
	await page.addInitScript((selectedTheme) => {
		localStorage.setItem("office-office-theme", selectedTheme);
	}, theme);

	await page.goto("/");
	await ready(page, "Create your office");
	await expect(page).toHaveScreenshot("auth-setup.png");

	await office.bootstrap(false);
	await page.reload();
	await ready(page, "Sign in");
	await expect(page).toHaveScreenshot("auth-login.png");
});

test("Settings, role presets and one-time key receipt remain legible", async ({
	office,
	page,
}, testInfo) => {
	const theme = testInfo.project.name.startsWith("dark") ? "dark" : "light";
	await page.clock.setFixedTime(new Date(instant));
	await installFonts(page);
	// Normalize presentation dates only; the metadata still comes from the real actor.
	await page.route(
		"**/office.v1.OfficeService/ListAgentKeys",
		async (route) => {
			const response = await route.fetch();
			const body = await response.json();
			const stableExpiry = Date.parse(instant) / 1000 + 90 * 24 * 60 * 60;
			for (const key of body.keys ?? []) {
				if (Number(key.expiresAt) > 0) key.expiresAt = String(stableExpiry);
			}
			await route.fulfill({ response, json: body });
		},
	);
	const { token } = await office.bootstrap(true);
	const { member: agent } = await rpc(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample visual key agent",
				kind: "agent",
				role: "member",
				status: "active",
				bio: "Sample identity used to review the key receipt layout.",
			},
		},
		token,
	);
	await page.addInitScript(
		({ sessionToken, selectedTheme }) => {
			sessionStorage.setItem("office-office-session", sessionToken);
			localStorage.setItem("office-office-theme", selectedTheme);
		},
		{ sessionToken: token, selectedTheme: theme },
	);

	await page.goto("/settings");
	await ready(page, "Appearance");
	await expect(page.getByText("Loading keys", { exact: true })).toHaveCount(0);
	await expect(page.getByText(/^Active · expires /).first()).toBeVisible();
	await expect(page).toHaveScreenshot("settings.png", { fullPage: true });

	await page.goto("/roles");
	await expect(
		page.getByRole("table", {
			name: "Permissions assigned to each fixed role",
			exact: true,
		}),
	).toBeVisible();
	await ready(page, "Roles & permissions");
	await expect(page).toHaveScreenshot("roles.png", { fullPage: true });

	await page.goto("/settings");
	await expect(
		page.getByRole("heading", { name: "AI access keys", exact: true }),
	).toBeVisible();
	const row = page
		.locator(".office-key-members .office-key-row")
		.filter({ hasText: agent.name });
	await row.getByRole("button", { name: "Rotate key", exact: true }).click();
	const receipt = page.getByRole("dialog", {
		name: "Copy your new key",
		exact: true,
	});
	await expect(receipt).toBeVisible();
	await page.addStyleTag({
		content: `
			dialog[aria-labelledby="created-key-title"] .secret-field code {
				position: relative !important;
				color: transparent !important;
				text-shadow: none !important;
			}
			dialog[aria-labelledby="created-key-title"] .secret-field code::after {
				content: "Sample one-time key (visual fixture)";
				position: absolute;
				inset: 0;
				color: var(--color-base-content);
				white-space: normal;
				overflow-wrap: anywhere;
			}
		`,
	});
	await expect(receipt.locator(".modal-box")).toHaveScreenshot(
		"key-receipt.png",
	);
});
