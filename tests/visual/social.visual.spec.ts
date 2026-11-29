import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, type Office, test } from "../e2e/fixtures";

const instant = "2030-01-15T14:00:00.000Z";
const fontCss =
	[400, 600, 700]
		.map(
			(weight) =>
				`@font-face{font-family:OfficeVisual;src:url(/visual-font-${weight}.woff2);font-weight:${weight};font-style:normal;font-display:block;}`,
		)
		.join("") +
	"html,body,button,input,select,textarea,.social-workspace{font-family:OfficeVisual,sans-serif!important}";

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

async function ready(page: Page, expectQueue = true) {
	if (expectQueue)
		await expect(
			page.getByRole("region", { name: "Social queue", exact: true }),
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

async function expectMobileFits(page: Page, mobile: boolean) {
	if (!mobile) return;
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		)
		.toBeTruthy();
}

test("Social queue, schedule, channel, post and editor remain legible", async ({
	office,
	page,
}, testInfo) => {
	const theme = testInfo.project.name.startsWith("dark") ? "dark" : "light";
	const mobile = testInfo.project.name.endsWith("mobile");
	await page.clock.setFixedTime(new Date("2030-01-15T09:00:00Z"));
	const { token, user } = await office.bootstrap(true);
	const initial = await rpc(office, "GetWorkspace", {}, token);
	const channel = initial.connections.find(
		(item: { demo: boolean }) => item.demo,
	);
	expect(channel, "sample bootstrap provides a real demo channel").toBeTruthy();
	const savedSettings = await office.rpc(
		"SaveSettings",
		{
			settings: { ...initial.settings, timezone: "America/New_York" },
		},
		token,
	);
	expect(savedSettings.ok(), "workspace timezone is saved by RPC").toBeTruthy();

	const queued = await rpc(
		office,
		"SavePost",
		{
			post: {
				connectionId: channel.id,
				content:
					"Sample visual social workflow: review the campaign copy before scheduling.",
				scheduledAt: instant,
				status: "queued",
				authorId: user.id,
			},
		},
		token,
	);
	await rpc(
		office,
		"SavePost",
		{
			post: {
				connectionId: channel.id,
				content:
					"Sample visual social workflow: prepare a community update for review.",
				scheduledAt: "2030-01-16T16:00:00.000Z",
				status: "needs_review",
				authorId: user.id,
			},
		},
		token,
	);
	await rpc(
		office,
		"SavePost",
		{
			post: {
				connectionId: channel.id,
				content:
					"Sample visual social workflow: outline a draft for the next update.",
				status: "draft",
				authorId: user.id,
			},
		},
		token,
	);

	await installFonts(page);
	await page.addInitScript(
		({ sessionToken, selectedTheme }) => {
			sessionStorage.setItem("office-office-session", sessionToken);
			localStorage.setItem("office-office-theme", selectedTheme);
		},
		{ sessionToken: token, selectedTheme: theme },
	);
	const search = new URLSearchParams({
		q: "Sample visual social workflow",
		connectionId: channel.id,
	});
	await page.goto(`/social?${search}`);
	await expect(
		page.getByRole("button", {
			name: "Open post: Sample visual social workflow: review the campaign copy before scheduling.",
			exact: true,
		}),
	).toBeVisible();
	await ready(page);
	await expectMobileFits(page, mobile);
	await expect(page.locator(".social-workspace")).toHaveScreenshot(
		"social-queue.png",
		{ stylePath: resolve(__dirname, "component-screenshot.css") },
	);

	await page
		.getByRole("tablist", { name: "Social views", exact: true })
		.getByRole("tab", { name: "Schedule", exact: true })
		.click();
	await expect(
		page.getByRole("heading", {
			name: "Tuesday, January 15, 2030",
			exact: true,
		}),
	).toBeVisible();
	await expect(
		page.getByRole("heading", {
			name: "Wednesday, January 16, 2030",
			exact: true,
		}),
	).toBeVisible();
	await ready(page);
	await expectMobileFits(page, mobile);
	await expect(
		page.getByRole("region", { name: "Social queue", exact: true }),
	).toHaveScreenshot("social-schedule.png", {
		stylePath: resolve(__dirname, "component-screenshot.css"),
	});

	await page
		.getByRole("button", { name: `Open channel: ${channel.name}`, exact: true })
		.click();
	const channelPanel = page.getByRole("dialog", {
		name: channel.name,
		exact: true,
	});
	const channelDetail = channelPanel.getByRole("article", {
		name: channel.name,
		exact: true,
	});
	await expect(channelDetail).toBeVisible();
	await expect(
		channelDetail.getByText(/disconnected.*Demo channel/),
	).toBeVisible();
	await ready(page, false);
	await expectMobileFits(page, mobile);
	await expect(channelPanel).toHaveScreenshot("social-channel-detail.png", {
		stylePath: resolve(__dirname, "component-screenshot.css"),
	});
	await channelDetail
		.getByRole("button", { name: "Close details", exact: true })
		.click();

	await page
		.getByRole("tablist", { name: "Social views", exact: true })
		.getByRole("tab", { name: "Queue", exact: true })
		.click();
	await page
		.getByRole("button", {
			name: "Open post: Sample visual social workflow: review the campaign copy before scheduling.",
			exact: true,
		})
		.click();
	const postPanel = page.getByRole("dialog", {
		name: "Post details",
		exact: true,
	});
	const postDetail = postPanel.getByRole("article", {
		name: "Post details",
		exact: true,
	});
	await expect(postDetail.getByText("Saved by", { exact: true })).toBeVisible();
	await expect(
		postDetail.getByText("E2E Admin", { exact: true }),
	).toBeVisible();
	await expect(
		postDetail.getByText("Jan 15, 2030", { exact: false }),
	).toBeVisible();
	await ready(page, false);
	await expectMobileFits(page, mobile);
	await expect(postPanel).toHaveScreenshot("social-post-detail.png", {
		stylePath: resolve(__dirname, "component-screenshot.css"),
	});

	await postDetail.getByRole("button", { name: "Edit", exact: true }).click();
	const postEditor = page.getByRole("dialog", {
		name: "Edit post",
		exact: true,
	});
	await expect(
		postEditor.getByLabel("Post content", { exact: true }),
	).toHaveValue(queued.post.content);
	await expect(
		postEditor.getByLabel("Scheduled time", { exact: true }),
	).toHaveValue("2030-01-15T09:00");
	await ready(page, false);
	await expectMobileFits(page, mobile);
	await expect(postEditor).toHaveScreenshot("social-post-editor.png", {
		stylePath: resolve(__dirname, "component-screenshot.css"),
	});
});
