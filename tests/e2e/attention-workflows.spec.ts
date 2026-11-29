import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

async function signIn(page: Page, token: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
}

async function createSampleRequest(
	office: Office,
	token: string,
	userId: string,
	title: string,
	requestId: string,
) {
	const response = await office.rpc(
		"CreateNotification",
		{
			requestId,
			title,
			body: `Sample request for ${title}.`,
			kind: "response_request",
			recipientIds: [userId],
		},
		token,
	);
	expect(response.ok(), "sample request is created through RPC").toBeTruthy();
	return (await response.json()).notifications[0];
}

async function expectSearchParams(
	page: Page,
	expected: Record<string, string>,
) {
	await expect
		.poll(() => {
			const search = new URL(page.url()).searchParams;
			return Object.fromEntries(
				Object.keys(expected).map((key) => [
					key,
					search.get(key) ?? (key === "scope" ? "inbox" : ""),
				]),
			);
		})
		.toEqual(expected);
}

test("Home activity stays readable with a legacy unsupported workspace timezone", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	const saved = await office.rpc(
		"SaveSettings",
		{ settings: { ...workspace.settings, timezone: "Sample/unsupported" } },
		token,
	);
	expect(saved.ok()).toBeTruthy();
	const customer = await office.rpc(
		"SaveCustomer",
		{
			customer: {
				name: "Sample timezone activity",
				company: "Sample company",
				status: "lead",
			},
		},
		token,
	);
	expect(customer.ok()).toBeTruthy();
	await signIn(page, token);
	await page.goto("/");
	await expect(
		page.getByRole("region", { name: "Recent activity", exact: true }),
	).toBeVisible();
	await expect(
		page
			.getByRole("region", { name: "Recent activity", exact: true })
			.getByRole("listitem"),
	).not.toHaveCount(0);
});

test("pending responses keep their detail and draft until the write resolves", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const first = await createSampleRequest(
		office,
		token,
		user.id,
		"Sample held response",
		"sample-held-response",
	);
	await createSampleRequest(
		office,
		token,
		user.id,
		"Sample other response",
		"sample-other-response",
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, token);
	await page.goto(`/notifications?notificationId=${first.id}`);
	const detail = page.getByRole("article", { name: first.title, exact: true });
	const note = detail.getByLabel("Response note (optional)");
	await note.fill("Sample response kept after a failed write");
	let release!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route("**/UpdateNotification", async (route) => {
		await held;
		await route.fulfill({
			status: 503,
			contentType: "application/json",
			body: JSON.stringify({
				code: "unavailable",
				message: "Sample temporary failure",
			}),
		});
	});
	try {
		await detail
			.getByRole("button", { name: "Acknowledge", exact: true })
			.click();
		await expect(note).toBeDisabled();
		await expect(
			page.getByRole("tab", { name: "Sent", exact: true }),
		).toBeDisabled();
		await expect(
			page.getByRole("button", {
				name: "Open notification: Sample other response",
				exact: true,
			}),
		).toBeDisabled();
		await expect(page.getByLabel("Status", { exact: true })).toBeDisabled();
		await expect(
			detail.getByRole("button", { name: "Close notification details" }),
		).toBeDisabled();
	} finally {
		release();
	}
	await expect(detail.getByRole("alert")).toContainText(
		"Sample temporary failure",
	);
	await expect(note).toHaveValue("Sample response kept after a failed write");
	await expect(
		page.getByRole("tab", { name: "Sent", exact: true }),
	).toBeEnabled();
});

test("notification draft and global command focus survive responsive mode changes", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const record = await createSampleRequest(
		office,
		token,
		user.id,
		"Sample responsive response",
		"sample-responsive-response",
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, token);
	await page.goto(`/notifications?notificationId=${record.id}`);
	const detail = page.getByRole("article", { name: record.title, exact: true });
	await detail
		.getByLabel("Response note (optional)")
		.fill("Sample draft across sizes");
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.click();
	const commands = page.getByRole("dialog", {
		name: "Workspace commands",
		exact: true,
	});
	await expect(commands).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("button", { name: "Open commands", exact: true }),
	).toBeFocused();
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.click();
	await expect(commands).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect.poll(() => page.locator("dialog:modal").count()).toBe(1);
	await commands.getByRole("combobox").fill("projects");
	await page.keyboard.press("Escape");
	await expect(commands).toHaveCount(0);
	await expect(
		page.getByRole("dialog", { name: record.title, exact: true }),
	).toHaveAttribute("aria-modal", "true");
	await expect(detail.getByLabel("Response note (optional)")).toHaveValue(
		"Sample draft across sizes",
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await expect(
		page.getByRole("dialog", { name: record.title, exact: true }),
	).toHaveAttribute("aria-modal", "false");
	await expect(detail.getByLabel("Response note (optional)")).toHaveValue(
		"Sample draft across sizes",
	);
});

test("a late focused read waits behind the open global modal on mobile", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const record = await createSampleRequest(
		office,
		token,
		user.id,
		"Sample delayed detail",
		"sample-delayed-detail",
	);
	let release!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route("**/GetNotification", async (route) => {
		const response = await route.fetch();
		await held;
		await route.fulfill({ response });
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page, token);
	await page.goto(`/notifications?notificationId=${record.id}`);
	await page
		.getByRole("button", { name: "Open commands", exact: true })
		.click();
	const commands = page.getByRole("dialog", {
		name: "Workspace commands",
		exact: true,
	});
	await expect(commands).toBeVisible();
	release();
	await expect(
		page.getByRole("article", {
			name: record.title,
			exact: true,
			includeHidden: true,
		}),
	).toBeAttached();
	await expect.poll(() => page.locator("dialog:modal").count()).toBe(1);
	await commands.getByRole("combobox").fill("projects");
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("dialog", { name: record.title, exact: true }),
	).toBeVisible();
	await expect(
		page.getByRole("dialog", { name: record.title, exact: true }),
	).toHaveAttribute("aria-modal", "true");
});

test("notification scope, status, and page survive back and reload", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	for (let index = 1; index <= 21; index += 1) {
		await createSampleRequest(
			office,
			token,
			user.id,
			`Sample: inbox page item ${index}`,
			`issue-17-inbox-${index}`,
		);
	}
	await signIn(page, token);
	await page.goto("/notifications");

	for (const name of ["My inbox", "Sent", "Office activity", "All"]) {
		await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
	}
	await page.getByRole("tab", { name: "My inbox", exact: true }).click();
	await page.getByLabel("Status", { exact: true }).selectOption("pending");
	await page.getByRole("button", { name: "Next", exact: true }).click();
	await expectSearchParams(page, {
		scope: "inbox",
		status: "pending",
		offset: "20",
	});
	await expect(
		page.getByRole("button", { name: /^Open notification:/ }),
	).toHaveCount(1);

	await page.reload();
	await expect(page.getByLabel("Status", { exact: true })).toHaveValue(
		"pending",
	);
	await expectSearchParams(page, {
		scope: "inbox",
		status: "pending",
		offset: "20",
	});
	await page.getByRole("tab", { name: "Sent", exact: true }).click();
	await expectSearchParams(page, { scope: "sent", status: "pending" });
	await page.getByRole("tab", { name: "Office activity", exact: true }).click();
	await expectSearchParams(page, { scope: "activity" });
	await expect(page.getByLabel("Status", { exact: true })).toHaveCount(0);
	await page
		.getByRole("button", { name: "Next activity", exact: true })
		.click();
	await expectSearchParams(page, { scope: "activity", activityOffset: "20" });
	await page.reload();
	await expectSearchParams(page, { scope: "activity", activityOffset: "20" });
	await page
		.getByRole("button", { name: "Previous activity", exact: true })
		.click();

	await page.getByRole("tab", { name: "Sent", exact: true }).click();
	await expectSearchParams(page, { scope: "sent", status: "pending" });
	await page.goBack();
	await expectSearchParams(page, { scope: "activity", activityOffset: "0" });
	await page.goBack();
	await expectSearchParams(page, { scope: "activity", activityOffset: "20" });
	await page.goBack();
	await expectSearchParams(page, { scope: "activity", activityOffset: "" });
	await page.goBack();
	await expectSearchParams(page, { scope: "sent", status: "pending" });
	await page.goBack();
	await expect(page.getByLabel("Status", { exact: true })).toHaveValue(
		"pending",
	);
	await expectSearchParams(page, {
		scope: "inbox",
		status: "pending",
		offset: "20",
	});
	await page.getByRole("tab", { name: "All", exact: true }).click();
	await expectSearchParams(page, { scope: "all", status: "pending" });
});

test("Home opens the exact real pending request and reading keeps it in attention", async ({
	office,
	page,
}) => {
	const { token: adminToken, user } = await office.bootstrap();
	const workspace = await (
		await office.rpc("GetWorkspace", {}, adminToken)
	).json();
	const task = workspace.tasks.find(
		(item: { title: string }) => item.title === "Sample task — plan launch",
	);
	expect(task).toBeDefined();
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample: attention manager",
				kind: "agent",
				role: "manager",
				status: "active",
			},
		},
		adminToken,
	);
	expect(created.ok()).toBeTruthy();
	const { secret } = await created.json();
	const exchange = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchange.ok()).toBeTruthy();
	const { token: managerToken } = await exchange.json();
	const title = "Sample: review the launch task";
	const response = await office.rpc(
		"CreateNotification",
		{
			requestId: "issue-17-home-task-response",
			title,
			body: "Sample request: review the task and share a response.",
			kind: "response_request",
			recipientIds: [user.id],
			sourceKind: "task",
			sourceId: task.id,
		},
		managerToken,
	);
	expect(
		response.ok(),
		"AI manager can send a request to the human admin",
	).toBeTruthy();
	const notification = (await response.json()).notifications[0];
	await signIn(page, adminToken);
	await page.goto("/");
	await page
		.getByRole("link", { name: `Open notification: ${title}`, exact: true })
		.click();
	await expect(page).toHaveURL(new RegExp(`notificationId=${notification.id}`));
	const detail = page.getByRole("dialog", { name: title, exact: true });
	await expect(detail).toBeVisible();
	await expect(detail.getByText("pending", { exact: true })).toBeVisible();
	await expect(
		detail.getByRole("link", { name: /Open related task/ }),
	).toBeVisible();
	await detail.getByRole("button", { name: "Mark read", exact: true }).click();
	await expect(detail.getByText("pending", { exact: true })).toBeVisible();
	await expect(detail.getByText(/^Read\b/)).toBeVisible();
	await expect(
		detail.getByRole("button", { name: "Mark read", exact: true }),
	).toHaveCount(0);

	await detail
		.getByRole("button", { name: "Close notification details", exact: true })
		.click();
	await page.getByRole("link", { name: "Home", exact: true }).click();
	await expect(page).toHaveURL(`${office.url}/`);
	await page.getByRole("button", { name: "Notifications, 0 unread" }).click();
	const bell = page.getByRole("dialog", { name: "Notifications", exact: true });
	await expect(
		bell.getByRole("heading", { name: "Needs attention" }),
	).toBeVisible();
	await expect(bell.getByText(title, { exact: true })).toBeVisible();
	await expect(bell.getByText("pending", { exact: true })).toBeVisible();
	await bell.getByRole("link", { name: "Respond", exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`notificationId=${notification.id}`));
	await expect(
		page.getByRole("article", { name: title, exact: true }),
	).toBeVisible();
	const responseDetail = page.getByRole("article", {
		name: title,
		exact: true,
	});
	await responseDetail
		.getByRole("button", { name: "Acknowledge", exact: true })
		.click();
	await expect(
		responseDetail.getByText("acknowledged", { exact: true }),
	).toBeVisible();
	const afterTask = await (
		await office.rpc("GetTask", { id: task.id }, adminToken)
	).json();
	expect(afterTask.task.column).toBe(task.column);
	expect(afterTask.task.revision).toBe(task.revision);
});

test("a focused request outside the list page opens without changing list filters", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const first = await createSampleRequest(
		office,
		token,
		user.id,
		"Sample oldest focused request",
		"sample-oldest-focused",
	);
	for (let i = 0; i < 21; i++)
		await createSampleRequest(
			office,
			token,
			user.id,
			`Sample newer request ${i}`,
			`sample-newer-${i}`,
		);
	await signIn(page, token);
	await page.goto(
		`/notifications?scope=inbox&status=pending&notificationId=${first.id}`,
	);
	await expect(
		page.getByRole("button", {
			name: `Open notification: ${first.title}`,
			exact: true,
		}),
	).toHaveCount(0);
	const detail = page.getByRole("article", { name: first.title, exact: true });
	await expect(detail).toBeVisible();
	await page.reload();
	await expect(detail).toBeVisible();
	await detail
		.getByRole("button", { name: "Close notification details", exact: true })
		.click();
	await expectSearchParams(page, {
		scope: "inbox",
		status: "pending",
		notificationId: "",
	});
	await expect(
		page.getByRole("button", { name: /^Open notification:/ }),
	).toHaveCount(20);
});

test("out-of-range attention and activity pages offer direct first-page recovery", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	await createSampleRequest(
		office,
		token,
		user.id,
		"Sample page recovery request",
		"sample-page-recovery",
	);
	await signIn(page, token);
	await page.goto("/notifications?scope=inbox&offset=1000000");
	await expect(
		page.getByRole("navigation", { name: "Notification pages", exact: true }),
	).toContainText("0 on this page");
	await page
		.getByRole("button", { name: "First notification page", exact: true })
		.click();
	await expect(
		page.getByRole("button", {
			name: "Open notification: Sample page recovery request",
			exact: true,
		}),
	).toBeVisible();
	await page.goto("/notifications?scope=activity&activityOffset=1000000");
	await expect(
		page.getByRole("navigation", { name: "Activity pages", exact: true }),
	).toContainText("0 on this page");
	await page
		.getByRole("button", { name: "First activity page", exact: true })
		.click();
	await expectSearchParams(page, { scope: "activity", activityOffset: "0" });
	await expect(
		page
			.getByRole("region", { name: "Office activity history", exact: true })
			.getByRole("listitem"),
	).not.toHaveCount(0);
});

test("an obsolete review notification opens the exact historical report without generic approval", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const createdReviewer = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample report reviewer",
				kind: "agent",
				role: "member",
				status: "active",
			},
		},
		token,
	);
	expect(createdReviewer.ok()).toBeTruthy();
	const { member, secret } = await createdReviewer.json();
	const exchange = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchange.ok()).toBeTruthy();
	const reviewerToken = (await exchange.json()).token;
	const created = await office.rpc(
		"SaveReport",
		{
			report: {
				title: "Sample historical review",
				kind: "research",
				status: "draft",
				body: "# Sample original evidence\n\nThe original review target.",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { report } = await created.json();
	const requested = await office.rpc(
		"RequestReportReview",
		{
			reportId: report.id,
			reportRevision: report.revision,
			reviewerIds: [member.id],
			requestId: "sample-historical-review",
		},
		token,
	);
	expect(requested.ok()).toBeTruthy();
	const inbox = await (
		await office.rpc("ListNotifications", { scope: "inbox" }, reviewerToken)
	).json();
	const notification = inbox.notifications.find(
		(item: { sourceKind: string }) => item.sourceKind === "report_review",
	);
	expect(notification).toBeDefined();
	await signIn(page, reviewerToken);
	await page.goto(`/notifications?notificationId=${notification.id}`);
	const detail = page.getByRole("article", {
		name: notification.title,
		exact: true,
	});
	await expect(
		detail.getByRole("link", {
			name: "Review this report or cancel its review request",
			exact: true,
		}),
	).toBeVisible();
	await expect(
		detail.getByRole("button", { name: "Acknowledge", exact: true }),
	).toHaveCount(0);
	const saved = await office.rpc(
		"SaveReport",
		{
			report: {
				...report,
				body: "# Sample newer evidence\n\nA different review target.",
			},
			expectedRevision: report.revision,
		},
		token,
	);
	expect(saved.ok()).toBeTruthy();
	await page
		.getByRole("button", { name: "Refresh notifications", exact: true })
		.click();
	await expect(detail.getByText("cancelled", { exact: true })).toBeVisible();
	await expect(
		detail.getByRole("button", { name: "Acknowledge", exact: true }),
	).toHaveCount(0);
	await detail
		.getByRole("link", { name: "Open related report review", exact: true })
		.click();
	await expect(page).toHaveURL(new RegExp(`revision=${report.revision}`));
	await expect(page.locator(".report-reader")).toContainText(
		"The original review target.",
	);
	await expect(page.locator(".report-reader")).not.toContainText(
		"A different review target.",
	);
	await expect(
		page.getByRole("button", {
			name: `Approve revision ${report.revision}`,
			exact: true,
		}),
	).toHaveCount(0);
});

test("an invalid notification selector keeps filters and never falls back to the first item", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const visible = await createSampleRequest(
		office,
		token,
		user.id,
		"Sample: visible request in the filtered list",
		"issue-17-invalid-selector-visible",
	);
	await signIn(page, token);
	await page.goto(
		"/notifications?scope=inbox&status=pending&offset=0&notificationId=missing-notification",
	);

	await expect(page.getByRole("alert")).toContainText(
		/notification (unavailable|not found)/i,
	);
	await expectSearchParams(page, {
		scope: "inbox",
		status: "pending",
		offset: "0",
		notificationId: "missing-notification",
	});
	await expect(
		page.getByRole("button", {
			name: `Open notification: ${visible.title}`,
			exact: true,
		}),
	).toBeVisible();
	await expect(
		page.getByRole("dialog", { name: visible.title, exact: true }),
	).toHaveCount(0);

	await page
		.getByRole("button", { name: "Clear notification link", exact: true })
		.click();
	await expectSearchParams(page, {
		scope: "inbox",
		status: "pending",
		offset: "0",
	});
	await expect(
		page.getByRole("dialog", { name: visible.title, exact: true }),
	).toHaveCount(0);
	await expect(
		page.getByRole("button", {
			name: `Open notification: ${visible.title}`,
			exact: true,
		}),
	).toBeVisible();
});

test("a dirty response is not rebased by a read retry onto an unseen claim", async ({
	office,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample claim sender",
				kind: "agent",
				role: "manager",
				status: "active",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { secret } = await created.json();
	const exchange = await office.rpc("ExchangeAgentKey", { key: secret });
	expect(exchange.ok()).toBeTruthy();
	const sender = (await exchange.json()).token;
	const title = "Sample captured response intent";
	const request = await office.rpc(
		"CreateNotification",
		{
			requestId: "sample-captured-response",
			title,
			body: "Sample request with concurrent recipient activity.",
			kind: "response_request",
			recipientIds: [user.id],
		},
		sender,
	);
	expect(request.ok()).toBeTruthy();
	const notification = (await request.json()).notifications[0];
	await signIn(page, token);
	await page.goto(`/notifications?notificationId=${notification.id}`);
	const detail = page.getByRole("article", { name: title, exact: true });
	const note = detail.getByLabel("Response note (optional)", { exact: true });
	await note.fill("Sample unsent human response");
	const claimed = await office.rpc(
		"UpdateNotification",
		{
			id: notification.id,
			expectedRevision: notification.revision,
			action: "claim",
			claimId: "sample-external-claim",
			note: "Sample other-tab claim",
		},
		token,
	);
	expect(claimed.ok()).toBeTruthy();
	const current = (await claimed.json()).notification;
	const read = await office.rpc(
		"UpdateNotification",
		{ id: notification.id, expectedRevision: current.revision, action: "read" },
		token,
	);
	expect(read.ok()).toBeTruthy();
	await detail.getByRole("button", { name: "Mark read", exact: true }).click();
	await expect(detail.getByRole("alert")).toContainText(
		/changed|newer|reload/i,
	);
	await expect(note).toHaveValue("Sample unsent human response");
	await expect(
		detail.getByRole("button", { name: "Acknowledge", exact: true }),
	).toBeDisabled();
	const before = await (
		await office.rpc("GetNotification", { id: notification.id }, token)
	).json();
	expect(before.notification.status).toBe("claimed");
	expect(before.notification.note).toBe("Sample other-tab claim");
	await detail
		.getByRole("button", { name: "Reload latest notification", exact: true })
		.click();
	await expect(note).toHaveValue("Sample unsent human response");
	await expect(
		detail.getByRole("button", { name: "Acknowledge", exact: true }),
	).toBeEnabled();
	await detail
		.getByRole("button", { name: "Acknowledge", exact: true })
		.click();
	await expect(detail.getByText("acknowledged", { exact: true })).toBeVisible();
	const saved = await (
		await office.rpc("GetNotification", { id: notification.id }, token)
	).json();
	expect(saved.notification.status).toBe("acknowledged");
	expect(saved.notification.note).toBe("Sample unsent human response");
	expect(saved.notification.claimId).toBe("sample-external-claim");
});
