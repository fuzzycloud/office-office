import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

type ReportRecord = {
	id: string;
	revision: number;
	body: string;
	[key: string]: unknown;
};

async function reportFixture(office: Office, token: string) {
	const response = await office.rpc(
		"SaveReport",
		{
			report: {
				title: "Sample exact review report",
				kind: "research",
				status: "published",
				body: "Sample first revision findings.",
			},
			expectedRevision: 0,
		},
		token,
	);
	expect(response.ok()).toBeTruthy();
	const { report } = (await response.json()) as { report: ReportRecord };
	expect(report.revision).toBe(1);
	return report;
}

async function advance(office: Office, token: string, report: ReportRecord) {
	const response = await office.rpc(
		"SaveReport",
		{
			report: { ...report, body: "Sample second revision findings." },
			expectedRevision: report.revision,
		},
		token,
	);
	expect(response.ok()).toBeTruthy();
	const receipt = (await response.json()) as { report: ReportRecord };
	expect(receipt.report.revision).toBe(2);
	return receipt.report;
}

async function reviewerFixture(office: Office, token: string) {
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample Designated Reader",
				email: "sample-reviewer19@example.test",
				kind: "human",
				role: "member",
				status: "active",
			},
			password: "sample-reviewer19-password-123",
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { member } = (await created.json()) as { member: { id: string } };
	const login = await office.rpc("Login", {
		email: "sample-reviewer19@example.test",
		password: "sample-reviewer19-password-123",
	});
	expect(login.ok()).toBeTruthy();
	const session = (await login.json()) as { token: string };
	return { id: member.id, token: session.token };
}

async function requestReview(
	office: Office,
	token: string,
	report: ReportRecord,
	reviewerId: string,
) {
	const response = await office.rpc(
		"RequestReportReview",
		{
			reportId: report.id,
			reportRevision: report.revision,
			reviewerIds: [reviewerId],
			requestId: `sample-review-${report.revision}`,
		},
		token,
	);
	expect(response.ok()).toBeTruthy();
	const receipt = (await response.json()) as {
		reviews: Array<{ id: string; status: string }>;
	};
	expect(receipt.reviews).toHaveLength(1);
	expect(receipt.reviews[0].status).toBe("pending");
	return receipt.reviews[0];
}

async function open(
	page: Page,
	base: string,
	token: string,
	id: string,
	revision?: number,
) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	const url = new URL("/reports", base);
	url.searchParams.set("sourceKind", "report");
	url.searchParams.set("sourceId", id);
	if (revision) url.searchParams.set("revision", String(revision));
	await page.goto(url.toString());
}

test("an old-target review draft survives its uncached revision link while decisions wait for the body", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const first = await reportFixture(office, token);
	await open(page, office.url, token, first.id);
	const reviews = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	await reviews
		.getByLabel("Designated reviewer", { exact: true })
		.selectOption(reviewer.id);
	await reviews
		.getByLabel("Review note", { exact: true })
		.fill("Sample unsent first-revision request.");
	const second = await advance(office, token, first);
	const pending = await requestReview(office, token, second, reviewer.id);
	await page
		.getByRole("button", { name: "Refresh report", exact: true })
		.click();
	await expect(page.getByText(second.body, { exact: true })).toBeVisible();
	await expect(reviews.getByLabel("Review note", { exact: true })).toHaveValue(
		"Sample unsent first-revision request.",
	);
	await expect(
		reviews.getByRole("button", { name: "Cancel review request", exact: true }),
	).toBeEnabled();
	let release!: () => void;
	const delivery = new Promise<void>((resolve) => {
		release = resolve;
	});
	let observed!: () => void;
	const held = new Promise<void>((resolve) => {
		observed = resolve;
	});
	let captured = false;
	await page.route("**/office.v1.OfficeService/GetReport", async (route) => {
		const request = route.request().postDataJSON();
		if (captured || request.id !== first.id || request.revision !== 1) {
			await route.continue();
			return;
		}
		captured = true;
		const response = await route.fetch();
		expect(response.ok()).toBeTruthy();
		expect((await response.json()).report).toMatchObject({
			id: first.id,
			revision: 1,
			body: first.body,
		});
		observed();
		await delivery;
		await route.fulfill({ response });
	});
	try {
		await reviews
			.getByRole("link", { name: "Open revision 1", exact: true })
			.click();
		await held;
		await expect(page).toHaveURL(
			(url) => url.searchParams.get("revision") === "1",
		);
		await expect(page.getByText(first.body, { exact: true })).toHaveCount(0);
		await expect(page.getByText(second.body, { exact: true })).toHaveCount(0);
		await expect(
			reviews.getByLabel("Review note", { exact: true }),
		).toHaveValue("Sample unsent first-revision request.");
		await expect(
			reviews.getByLabel("Designated reviewer", { exact: true }),
		).toHaveValue(reviewer.id);
		await expect(
			reviews.getByRole("button", {
				name: /Approve revision|Request changes|Cancel review request/,
				disabled: false,
			}),
		).toHaveCount(0);
	} finally {
		release();
	}
	await expect(page.getByText(first.body, { exact: true })).toBeVisible();
	await expect(reviews.getByLabel("Review note", { exact: true })).toHaveValue(
		"Sample unsent first-revision request.",
	);
	await expect(
		reviews.getByLabel("Designated reviewer", { exact: true }),
	).toHaveValue(reviewer.id);
	await expect(
		reviews.getByRole("button", {
			name: "Request review of revision 2",
			exact: true,
			disabled: false,
		}),
	).toHaveCount(0);
	const retained = await office.rpc(
		"ListReportReviews",
		{ reportId: first.id },
		token,
	);
	expect(retained.ok()).toBeTruthy();
	expect((await retained.json()).reviews).toEqual([
		expect.objectContaining({
			id: pending.id,
			reportRevision: 2,
			status: "pending",
			revision: 1,
		}),
	]);
});

test("a failed eligibility refresh keeps the request draft but disables fresh submission until recovery", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const report = await reportFixture(office, token);
	await open(page, office.url, token, report.id, 1);
	const request = page.getByRole("region", {
		name: "Request report review",
		exact: true,
	});
	await request
		.getByLabel("Designated reviewer", { exact: true })
		.selectOption(reviewer.id);
	await request
		.getByLabel("Review note", { exact: true })
		.fill("Sample request note retained through eligibility failure.");
	await expect(
		request.getByRole("button", {
			name: "Request review of revision 1",
			exact: true,
		}),
	).toBeEnabled();
	await page.route(
		"**/office.v1.OfficeService/GetReportReviewContext",
		(route) =>
			route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample eligibility read unavailable",
				},
			}),
		{ times: 1 },
	);
	const failed = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetReportReviewContext") &&
			response.status() === 503,
	);
	await page
		.getByRole("button", { name: "Refresh report", exact: true })
		.click();
	await failed;
	await expect(request.getByRole("alert")).toContainText(
		"Sample eligibility read unavailable",
	);
	await expect(request.getByLabel("Review note", { exact: true })).toHaveValue(
		"Sample request note retained through eligibility failure.",
	);
	await expect(
		request.getByLabel("Designated reviewer", { exact: true }),
	).toHaveValue(reviewer.id);
	await expect(
		request.getByRole("button", {
			name: "Request review of revision 1",
			exact: true,
			disabled: false,
		}),
	).toHaveCount(0);
	const recovered = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetReportReviewContext") && response.ok(),
	);
	await request
		.getByRole("button", { name: "Retry review eligibility", exact: true })
		.click();
	const response = await recovered;
	expect(await response.json()).toMatchObject({
		reportId: report.id,
		reportRevision: 1,
		canRequestReview: true,
	});
	await expect(
		request.getByRole("button", {
			name: "Request review of revision 1",
			exact: true,
		}),
	).toBeEnabled();
	await expect(request.getByLabel("Review note", { exact: true })).toHaveValue(
		"Sample request note retained through eligibility failure.",
	);
});

test("a failed body refresh keeps the decision note but disables fresh decisions until recovery", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const report = await reportFixture(office, token);
	const pending = await requestReview(office, token, report, reviewer.id);
	await open(page, office.url, reviewer.token, report.id, 1);
	const reviews = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	await expect(
		reviews.getByRole("button", { name: "Approve revision 1", exact: true }),
	).toBeEnabled();
	await reviews
		.getByLabel("Decision note", { exact: true })
		.fill("Sample decision note retained through body read failure.");
	await page.route(
		"**/office.v1.OfficeService/GetReport",
		(route) =>
			route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample report body read unavailable",
				},
			}),
		{ times: 1 },
	);
	const failed = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetReport") && response.status() === 503,
	);
	await page
		.getByRole("button", { name: "Refresh report", exact: true })
		.click();
	await failed;
	await expect(
		page
			.getByRole("alert")
			.filter({ hasText: "Sample report body read unavailable" })
			.first(),
	).toBeVisible();
	await expect(page.getByText(report.body, { exact: true })).toBeVisible();
	await expect(
		reviews.getByLabel("Decision note", { exact: true }),
	).toHaveValue("Sample decision note retained through body read failure.");
	await expect(
		reviews.getByRole("button", {
			name: /Approve revision|Request changes|Cancel review request/,
			disabled: false,
		}),
	).toHaveCount(0);
	const recovered = page.waitForResponse(
		(response) => response.url().endsWith("/GetReport") && response.ok(),
	);
	await page
		.getByRole("button", { name: "Refresh report", exact: true })
		.click();
	const response = await recovered;
	expect((await response.json()).report).toMatchObject({
		id: report.id,
		revision: 1,
		body: report.body,
	});
	await expect(
		reviews.getByRole("button", { name: "Approve revision 1", exact: true }),
	).toBeEnabled();
	await expect(
		reviews.getByLabel("Decision note", { exact: true }),
	).toHaveValue("Sample decision note retained through body read failure.");
	await reviews
		.getByRole("button", { name: "Approve revision 1", exact: true })
		.click();
	await expect(reviews.getByText("approved", { exact: true })).toBeVisible();
	const confirmed = await office.rpc(
		"ListReportReviews",
		{ reportId: report.id },
		reviewer.token,
	);
	expect(confirmed.ok()).toBeTruthy();
	expect((await confirmed.json()).reviews).toEqual([
		expect.objectContaining({
			id: pending.id,
			status: "approved",
			revision: 2,
			note: "Sample decision note retained through body read failure.",
		}),
	]);
});

test("a role-transition history failure keeps an unsent decision note visible and read-only", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const report = await reportFixture(office, token);
	const pending = await requestReview(office, token, report, reviewer.id);
	await open(page, office.url, reviewer.token, report.id, 1);
	const reviews = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	await expect(
		reviews.getByRole("button", { name: "Approve revision 1", exact: true }),
	).toBeEnabled();
	const note =
		"Sample unsent decision preserved across live demotion and history failure.";
	await reviews.getByLabel("Decision note", { exact: true }).fill(note);
	const memberRead = await office.rpc("GetMember", { id: reviewer.id }, token);
	expect(memberRead.ok()).toBeTruthy();
	const { member } = await memberRead.json();
	const demoted = await office.rpc(
		"SaveMember",
		{ member: { ...member, role: "viewer" } },
		token,
	);
	expect(demoted.ok()).toBeTruthy();
	expect((await demoted.json()).member.role).toBe("viewer");
	let oldReadStarted!: () => void;
	const oldRead = new Promise<void>((resolve) => {
		oldReadStarted = resolve;
	});
	let releaseOldRead!: () => void;
	const oldDelivery = new Promise<void>((resolve) => {
		releaseOldRead = resolve;
	});
	let historyReads = 0;
	await page.route(
		"**/office.v1.OfficeService/ListReportReviews",
		async (route) => {
			expect(route.request().headers().authorization).toBe(
				`Bearer ${reviewer.token}`,
			);
			expect(route.request().postDataJSON().reportId).toBe(report.id);
			historyReads++;
			if (historyReads === 1) {
				// Refresh begins this old-role read before refreshing workspace policy.
				const response = await route.fetch();
				expect(response.ok()).toBeTruthy();
				oldReadStarted();
				await oldDelivery;
				await route.fulfill({ response });
			} else if (historyReads === 2) {
				// Only the new-role key fails; later retries use the actual server.
				await route.fulfill({
					status: 503,
					json: {
						code: "unavailable",
						message: "Sample new-role review history unavailable",
					},
				});
			} else {
				await route.continue();
			}
		},
	);
	await page.route(
		"**/office.v1.OfficeService/GetWorkspace",
		async (route) => {
			const response = await route.fetch();
			expect(response.ok()).toBeTruthy();
			expect((await response.json()).currentUser).toMatchObject({
				id: reviewer.id,
				role: "viewer",
			});
			await oldRead;
			await route.fulfill({ response });
		},
		{ times: 1 },
	);
	const viewerRead = page.waitForResponse(
		(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
	);
	const failedHistory = page.waitForResponse(
		(response) =>
			response.url().endsWith("/ListReportReviews") &&
			response.status() === 503,
	);
	try {
		await page
			.getByRole("button", { name: "Refresh report", exact: true })
			.click();
		const workspace = await viewerRead;
		expect((await workspace.json()).currentUser).toMatchObject({
			id: reviewer.id,
			role: "viewer",
		});
		await failedHistory;
		await expect(
			reviews
				.getByRole("alert")
				.filter({ hasText: "Sample new-role review history unavailable" }),
		).toBeVisible();
		await expect(page.getByText(report.body, { exact: true })).toBeVisible();
		await expect(
			reviews.getByLabel("Decision note", { exact: true }),
		).toHaveValue(note);
		await expect(
			reviews.getByLabel("Decision note", { exact: true }),
		).toHaveAttribute("readonly", "");
		await expect(
			reviews.getByRole("button", {
				name: /Approve revision|Request changes|Cancel review request|Retry original decision/,
				disabled: false,
			}),
		).toHaveCount(0);
		const recovered = page.waitForResponse(
			(response) =>
				response.url().endsWith("/ListReportReviews") && response.ok(),
		);
		await reviews
			.getByRole("button", { name: "Retry reviews", exact: true })
			.click();
		const response = await recovered;
		expect((await response.json()).reviews).toEqual([
			expect.objectContaining({
				id: pending.id,
				revision: 1,
				status: "pending",
			}),
		]);
		await expect(reviews.getByText("pending", { exact: true })).toBeVisible();
		await expect(
			reviews.getByRole("alert").filter({
				hasText: "Sample new-role review history unavailable",
			}),
		).toHaveCount(0);
		await expect(
			reviews.getByLabel("Decision note", { exact: true }),
		).toHaveValue(note);
		await expect(
			reviews.getByLabel("Decision note", { exact: true }),
		).toHaveAttribute("readonly", "");
		await expect(
			reviews.getByRole("button", {
				name: /Approve revision|Request changes|Cancel review request|Retry original decision/,
				disabled: false,
			}),
		).toHaveCount(0);
	} finally {
		releaseOldRead();
	}
});

test("a designated reviewer demoted to Viewer keeps readable history without decision actions", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const report = await reportFixture(office, token);
	const pending = await requestReview(office, token, report, reviewer.id);
	await open(page, office.url, reviewer.token, report.id, 1);
	const reviews = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	await expect(
		reviews.getByRole("button", { name: "Approve revision 1", exact: true }),
	).toBeEnabled();
	await page.getByRole("link", { name: "Projects", exact: true }).click();
	await expect(page).toHaveURL(/\/projects(?:\?|$)/);
	const read = await office.rpc("GetMember", { id: reviewer.id }, token);
	expect(read.ok()).toBeTruthy();
	const { member } = await read.json();
	const demoted = await office.rpc(
		"SaveMember",
		{ member: { ...member, role: "viewer" } },
		token,
	);
	expect(demoted.ok()).toBeTruthy();
	expect((await demoted.json()).member.role).toBe("viewer");
	const refreshedWorkspace = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetWorkspace") &&
			response.request().method() === "POST",
	);
	await page.goBack();
	const response = await refreshedWorkspace;
	expect(response.ok()).toBeTruthy();
	const workspace = await response.json();
	expect(workspace.currentUser.id).toBe(reviewer.id);
	expect(workspace.currentUser.role).toBe("viewer");
	await expect(page).toHaveURL(
		(url) =>
			url.pathname === "/reports" &&
			url.searchParams.get("sourceId") === report.id &&
			url.searchParams.get("revision") === "1",
	);
	await expect(page.getByText(report.body, { exact: true })).toBeVisible();
	await expect(reviews.getByText("pending", { exact: true })).toBeVisible();
	await expect(
		reviews.getByRole("button", {
			name: /Approve revision|Request changes|Cancel review request/,
			disabled: false,
		}),
	).toHaveCount(0);
	const denied = await office.rpc(
		"DecideReportReview",
		{
			reviewId: pending.id,
			expectedRevision: 1,
			status: "approved",
			note: "Sample denied Viewer decision",
		},
		reviewer.token,
	);
	expect(denied.status()).toBe(403);
	const retained = await office.rpc(
		"ListReportReviews",
		{ reportId: report.id },
		reviewer.token,
	);
	expect(retained.ok()).toBeTruthy();
	expect((await retained.json()).reviews).toEqual([
		expect.objectContaining({
			id: pending.id,
			status: "pending",
			reportRevision: 1,
			revision: 1,
		}),
	]);
});

test("historical report content cannot approve a different revision", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const first = await reportFixture(office, token);
	const oldReview = await requestReview(office, token, first, reviewer.id);
	const second = await advance(office, token, first);
	const pending = await requestReview(office, token, second, reviewer.id);
	await open(page, office.url, reviewer.token, first.id, 1);
	await expect(page.getByText(first.body, { exact: true })).toBeVisible();
	const reviews = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	await expect(
		reviews.getByRole("button", { name: "Approve revision 2", exact: true }),
	).toHaveCount(0);
	await reviews
		.getByRole("link", { name: "Open revision 2", exact: true })
		.click();
	await expect(page.getByText(second.body, { exact: true })).toBeVisible();
	await expect(page.getByText(first.body, { exact: true })).toHaveCount(0);
	await reviews
		.getByRole("button", { name: "Approve revision 2", exact: true })
		.click();
	await expect(reviews.getByText("approved", { exact: true })).toBeVisible();
	const listed = await office.rpc(
		"ListReportReviews",
		{ reportId: first.id },
		reviewer.token,
	);
	expect(listed.ok()).toBeTruthy();
	const history = (await listed.json()) as {
		reviews: Array<{ id: string; status: string; reportRevision: number }>;
	};
	expect(history.reviews).toHaveLength(2);
	expect(
		history.reviews.find((review) => review.id === oldReview.id),
	).toMatchObject({ status: "cancelled", reportRevision: 1 });
	expect(
		history.reviews.find((review) => review.id === pending.id),
	).toMatchObject({ status: "approved", reportRevision: 2 });
	const retained = await office.rpc(
		"GetReport",
		{ id: first.id, revision: 1 },
		reviewer.token,
	);
	expect(retained.ok()).toBeTruthy();
	expect((await retained.json()).report.body).toBe(first.body);
});

test("a historical report remains read-only when list filters exclude it", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const first = await reportFixture(office, token);
	const second = await advance(office, token, first);
	await open(page, office.url, token, first.id, 1);
	await expect(page.getByText(first.body, { exact: true })).toBeVisible();
	await page
		.getByLabel("Search reports", { exact: true })
		.fill("No sample report matches this query");
	await expect(
		page.getByText("No reports match these filters", { exact: true }),
	).toBeVisible();
	await expect(page.getByText(first.body, { exact: true })).toBeVisible();
	await expect(
		page.getByRole("button", {
			name: "Edit report",
			exact: true,
			disabled: false,
		}),
	).toHaveCount(0);
	await expect(
		page.getByRole("button", {
			name: "Request review of revision 1",
			exact: true,
		}),
	).toHaveCount(0);
	await page
		.getByRole("button", { name: "View latest revision", exact: true })
		.click();
	await expect(page.getByText(second.body, { exact: true })).toBeVisible();
});

test("a review request draft keeps its observed revision across route-entry refetch", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const reviewer = await reviewerFixture(office, token);
	const first = await reportFixture(office, token);
	await open(page, office.url, token, first.id);
	await expect(page.getByText(first.body, { exact: true })).toBeVisible();
	const reviews = page.getByRole("region", {
		name: "Report review",
		exact: true,
	});
	await reviews
		.getByLabel("Designated reviewer", { exact: true })
		.selectOption(reviewer.id);
	await reviews
		.getByLabel("Review note", { exact: true })
		.fill("Unsent sample note about the first revision.");
	await advance(office, token, first);
	// The rebuilt reader exposes an explicit refresh; observe its actual RPC result.
	const refetched = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetReport") &&
			response.request().method() === "POST",
	);
	await page
		.getByRole("button", { name: "Refresh report", exact: true })
		.click();
	const response = await refetched;
	expect(response.ok()).toBeTruthy();
	expect((await response.json()).report.revision).toBe(2);
	await expect(reviews.getByLabel("Review note", { exact: true })).toHaveValue(
		"Unsent sample note about the first revision.",
	);
	await expect(
		reviews.getByLabel("Designated reviewer", { exact: true }),
	).toHaveValue(reviewer.id);
	await expect(
		reviews.getByRole("button", {
			name: "Request review of revision 2",
			exact: true,
			disabled: false,
		}),
	).toHaveCount(0);
	const listed = await office.rpc(
		"ListReportReviews",
		{ reportId: first.id },
		token,
	);
	expect(listed.ok()).toBeTruthy();
	expect((await listed.json()).reviews ?? []).toHaveLength(0);
});
