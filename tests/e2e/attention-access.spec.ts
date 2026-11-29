import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

async function signIn(page: Page, token: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
}

async function agent(
	office: Office,
	admin: string,
	name: string,
	role: string,
) {
	const response = await office.rpc(
		"SaveMember",
		{
			member: { name, kind: "agent", role, status: "active" },
		},
		admin,
	);
	expect(response.ok()).toBeTruthy();
	const { member, secret } = await response.json();
	const exchange = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchange.ok()).toBeTruthy();
	return { member, token: (await exchange.json()).token as string };
}

async function request(
	office: Office,
	sender: string,
	recipientId: string,
	title: string,
	body: string,
) {
	const response = await office.rpc(
		"CreateNotification",
		{
			requestId: "sample-attention-access-request",
			kind: "response_request",
			title,
			body,
			recipientIds: [recipientId],
		},
		sender,
	);
	expect(response.ok()).toBeTruthy();
	return (await response.json()).notifications[0];
}

test("demoted administrators cannot redisplay cached third-party notification details", async ({
	office,
	page,
}) => {
	const { token: guardian } = await office.bootstrap(false);
	const viewer = await agent(
		office,
		guardian,
		"Sample temporary administrator",
		"admin",
	);
	const sender = await agent(
		office,
		guardian,
		"Sample private sender",
		"manager",
	);
	const recipient = await agent(
		office,
		guardian,
		"Sample private recipient",
		"viewer",
	);
	const title = "Sample third-party private title";
	const body =
		"Sample private body available only to its participants and current administrators.";
	const notification = await request(
		office,
		sender.token,
		recipient.member.id,
		title,
		body,
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, viewer.token);
	await page.goto(`/notifications?scope=all&notificationId=${notification.id}`);
	const detail = page.getByRole("article", { name: title, exact: true });
	await expect(detail).toBeVisible();
	await expect(detail.getByText(body, { exact: true })).toBeVisible();
	await page.getByRole("link", { name: "Home", exact: true }).click();

	const demoted = await office.rpc(
		"SaveMember",
		{
			member: { ...viewer.member, role: "viewer" },
		},
		guardian,
	);
	expect(demoted.ok()).toBeTruthy();
	const current = await office.rpc("GetWorkspace", {}, viewer.token);
	expect(current.ok()).toBeTruthy();
	expect((await current.json()).currentUser.role).toBe("viewer");

	// Hold the real denied response so a cached Admin record cannot flash while
	// the new workspace role is already known and the focused read is pending.
	let release: () => void = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(
		"**/office.v1.OfficeService/GetNotification",
		async (route) => {
			const response = await route.fetch();
			expect(response.status()).toBe(404);
			await held;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	try {
		await page.goBack();
		await expect(
			page.getByRole("alert").filter({ hasText: "Only administrators" }),
		).toContainText("Only administrators can view all notifications.");
		await expect(page.getByText(title, { exact: true })).toHaveCount(0);
		await expect(page.getByText(body, { exact: true })).toHaveCount(0);
	} finally {
		release();
	}
	await expect(page.getByText(title, { exact: true })).toHaveCount(0);
	await expect(page.getByText(body, { exact: true })).toHaveCount(0);
});

test("a sender's unsent cancellation note remains visible when the recipient handles the request", async ({
	office,
	page,
}) => {
	const { token: admin } = await office.bootstrap(false);
	const sender = await agent(
		office,
		admin,
		"Sample cancellation sender",
		"manager",
	);
	const recipient = await agent(
		office,
		admin,
		"Sample responding recipient",
		"viewer",
	);
	const title = "Sample independently handled request";
	const notification = await request(
		office,
		sender.token,
		recipient.member.id,
		title,
		"Sample request awaiting a recipient response.",
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, sender.token);
	await page.goto(
		`/notifications?scope=sent&notificationId=${notification.id}`,
	);
	const detail = page.getByRole("article", { name: title, exact: true });
	const note = detail.getByLabel("Response note (optional)", { exact: true });
	const unsent = "Sample unsent sender cancellation context";
	await note.fill(unsent);
	await expect(
		detail.getByRole("button", { name: "Cancel notification", exact: true }),
	).toBeVisible();

	const handled = await office.rpc(
		"UpdateNotification",
		{
			id: notification.id,
			expectedRevision: notification.revision,
			action: "acknowledge",
			claimId: "",
			note: "Sample recipient handled this request",
		},
		recipient.token,
	);
	expect(handled.ok()).toBeTruthy();
	const receipt = (await handled.json()).notification;
	expect(receipt.status).toBe("acknowledged");
	await page
		.getByRole("button", { name: "Refresh notifications", exact: true })
		.click();
	await expect(detail.getByRole("alert")).toContainText(
		"This notification changed",
	);
	await expect(note).toBeVisible();
	await expect(note).toHaveValue(unsent);
	await expect(note).toHaveJSProperty("readOnly", true);
	await detail
		.getByRole("button", { name: "Reload latest notification", exact: true })
		.click();
	await expect(note).toBeVisible();
	await expect(note).toHaveValue(unsent);
	await expect(note).toHaveJSProperty("readOnly", true);
	await expect(
		detail.getByText(
			"Your unsent note is kept here for copying; it has not been submitted.",
			{ exact: true },
		),
	).toBeVisible();
	await expect(
		detail.getByRole("button", { name: "Cancel notification", exact: true }),
	).toHaveCount(0);
	const current = await office.rpc(
		"GetNotification",
		{ id: notification.id },
		sender.token,
	);
	expect(current.ok()).toBeTruthy();
	expect((await current.json()).notification).toMatchObject({
		revision: receipt.revision,
		status: "acknowledged",
		note: receipt.note,
	});
});

test("live Admin demotion hides cached restricted activity across Home, bell and history", async ({
	office,
	page,
}) => {
	const { token: guardian } = await office.bootstrap(false);
	const viewer = await agent(
		office,
		guardian,
		"Sample feed administrator",
		"admin",
	);
	await agent(office, guardian, "Sample restricted feed event", "member");
	const marker = "Agent key created";
	const initial = await office.rpc(
		"ListActivity",
		{ pageSize: 20 },
		viewer.token,
	);
	expect(initial.ok()).toBeTruthy();
	expect((await initial.json()).entries).toContainEqual(
		expect.objectContaining({ summary: marker, adminOnly: true }),
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, viewer.token);
	await page.goto("/");
	const homeActivity = page.getByRole("region", {
		name: "Recent activity",
		exact: true,
	});
	await expect(
		homeActivity.getByText(marker, { exact: true }).first(),
	).toBeVisible();
	await page.getByRole("button", { name: /^Notifications/ }).click();
	const bell = page.getByRole("dialog", { name: "Notifications", exact: true });
	await expect(bell.getByText(marker, { exact: true }).first()).toBeVisible();
	await bell
		.getByRole("button", { name: "Close notifications", exact: true })
		.click();
	await page
		.getByRole("link", { name: "Open activity history", exact: true })
		.click();
	const history = page.getByRole("region", {
		name: "Office activity history",
		exact: true,
	});
	await expect(
		history.getByText(marker, { exact: true }).first(),
	).toBeVisible();
	await page.getByRole("link", { name: "Settings", exact: true }).click();

	const demoted = await office.rpc(
		"SaveMember",
		{
			member: { ...viewer.member, role: "viewer" },
		},
		guardian,
	);
	expect(demoted.ok()).toBeTruthy();
	const current = await office.rpc("GetWorkspace", {}, viewer.token);
	expect(current.ok()).toBeTruthy();
	expect((await current.json()).currentUser.role).toBe("viewer");

	let release: () => void = () => {};
	let held = new Promise<void>((resolve) => {
		release = resolve;
	});
	let heldSizes = new Set([5, 8]);
	await page.route("**/office.v1.OfficeService/ListActivity", async (route) => {
		const pageSize = Number(route.request().postDataJSON().pageSize);
		const hold = heldSizes.has(pageSize);
		const gate = held;
		const response = await route.fetch();
		expect(response.ok()).toBeTruthy();
		const body = await response.json();
		expect(body.entries ?? []).not.toContainEqual(
			expect.objectContaining({ adminOnly: true }),
		);
		expect(body.entries ?? []).not.toContainEqual(
			expect.objectContaining({ summary: marker }),
		);
		if (hold) await gate;
		await route.fulfill({ response });
	});
	const delivered = (size: number) =>
		page.waitForResponse(
			(response) =>
				response.url().endsWith("/office.v1.OfficeService/ListActivity") &&
				Number(response.request().postDataJSON().pageSize) === size,
			{ timeout: 30000 },
		);
	const homeDelivered = delivered(5);
	const bellDelivered = delivered(8);
	try {
		await page.getByRole("link", { name: "Home", exact: true }).click();
		const sidebar = page.getByRole("complementary", {
			name: "Workspace sidebar",
			exact: true,
		});
		await expect(sidebar.getByText("viewer", { exact: true })).toBeVisible();
		await expect
			.soft(homeActivity.getByText(marker, { exact: true }))
			.toHaveCount(0, { timeout: 1000 });
		await page.getByRole("button", { name: /^Notifications/ }).click();
		await expect(bell).toBeVisible();
		await expect
			.soft(bell.getByText(marker, { exact: true }))
			.toHaveCount(0, { timeout: 1000 });
		await bell
			.getByRole("button", { name: "Close notifications", exact: true })
			.click();
	} finally {
		release();
	}
	await (await homeDelivered).finished();
	await (await bellDelivered).finished();
	await expect(homeActivity.getByText(marker, { exact: true })).toHaveCount(0);

	// Allow the active Home refresh on route entry to finish; only history's own
	// response is held, so its cached restricted rows are checked while pending.
	heldSizes = new Set([20]);
	held = new Promise<void>((resolve) => {
		release = resolve;
	});
	const historyDelivered = delivered(20);
	try {
		await page
			.getByRole("link", { name: "Open activity history", exact: true })
			.click();
		await expect(history).toBeVisible();
		await expect
			.soft(history.getByText(marker, { exact: true }))
			.toHaveCount(0, { timeout: 1000 });
	} finally {
		release();
	}
	await (await historyDelivered).finished();
	await expect(history.getByText(marker, { exact: true })).toHaveCount(0);
});
