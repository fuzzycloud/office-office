import type { Page } from "@playwright/test";
import { expect, type Office, test } from "./fixtures";

type Report = {
	id: string;
	title: string;
	status: string;
	body: string;
	revision: number;
};

async function openReports(page: Page, url: string, token: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(url);
	await page.getByRole("link", { name: "Reports", exact: true }).click();
}

async function saveReport(
	office: Office,
	token: string,
	title: string,
	status: "draft" | "published" = "draft",
) {
	const body = `Sample body for ${title}.`;
	const response = await office.rpc(
		"SaveReport",
		{
			report: {
				title,
				summary: `Sample summary for ${title}.`,
				body,
				kind: "research",
				status,
				topic: "Issue 19 report workflow",
				period: "Issue 19",
			},
		},
		token,
	);
	expect(
		response.ok(),
		`sample report ${title} is saved through RPC`,
	).toBeTruthy();
	return (await response.json()).report as Report;
}

function reportRow(page: Page, title: string) {
	return page.getByRole("button", { name: new RegExp(title), exact: false });
}

function reportReaderHeading(page: Page, title: string) {
	return page
		.locator(".report-reader")
		.getByRole("heading", { name: title, exact: true });
}

test("report query, status, and exact selection survive reload and browser history", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const first = await saveReport(office, token, "Issue 19 sample draft alpha");
	const second = await saveReport(office, token, "Issue 19 sample draft beta");
	await saveReport(office, token, "Issue 19 sample published", "published");
	await openReports(page, office.url, token);

	await page.getByLabel("Search reports", { exact: true }).fill("Issue 19");
	await page.getByLabel("Status", { exact: true }).selectOption("draft");
	await expect(page.locator(".report-list-item")).toHaveCount(2);
	await reportRow(page, first.title).click();
	await expect(reportReaderHeading(page, first.title)).toBeVisible();

	function expectReportUrl(id: string) {
		const search = new URL(page.url()).searchParams;
		expect(search.get("q")).toBe("Issue 19");
		expect(search.get("status")).toBe("draft");
		expect(search.get("sourceKind")).toBe("report");
		expect(search.get("sourceId")).toBe(id);
	}
	expectReportUrl(first.id);

	await reportRow(page, second.title).click();
	await expect(reportReaderHeading(page, second.title)).toBeVisible();
	expectReportUrl(second.id);

	await page.goBack();
	await expect(reportReaderHeading(page, first.title)).toBeVisible();
	expectReportUrl(first.id);
	await page.reload();
	await expect(page.getByLabel("Search reports", { exact: true })).toHaveValue(
		"Issue 19",
	);
	await expect(page.getByLabel("Status", { exact: true })).toHaveValue("draft");
	await expect(reportReaderHeading(page, first.title)).toBeVisible();
	expectReportUrl(first.id);
});

test("browser Back requires a clear choice before discarding an edited report body", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const first = await saveReport(office, token, "Issue 19 dirty draft alpha");
	await saveReport(office, token, "Issue 19 dirty draft beta");
	await openReports(page, office.url, token);
	await reportRow(page, first.title).click();
	await expect(reportReaderHeading(page, first.title)).toBeVisible();
	await page.getByRole("button", { name: "Edit report", exact: true }).click();

	const editor = page.getByRole("form", { name: "Report editor", exact: true });
	const draftBody =
		"Issue 19 unsaved report body: preserve this exact text until I choose what to do.";
	await editor.getByLabel("Report content", { exact: true }).fill(draftBody);

	await page.goBack();
	const discardDialog = page.getByRole("dialog", {
		name: "Unsaved report changes",
		exact: true,
	});
	await expect(discardDialog).toBeVisible();
	await discardDialog
		.getByRole("button", { name: "Keep editing", exact: true })
		.click();
	await expect(editor).toBeVisible();
	await expect(
		editor.getByLabel("Report content", { exact: true }),
	).toHaveValue(draftBody);

	await page.goBack();
	await expect(discardDialog).toBeVisible();
	await discardDialog
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	const unchanged = await office.rpc("GetReport", { id: first.id }, token);
	expect(unchanged.ok()).toBeTruthy();
	expect((await unchanged.json()).report).toMatchObject({
		body: first.body,
		revision: first.revision,
	});
});

test("a missing selected report keeps its filters and never falls back to another report", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const existing = await saveReport(office, token, "Issue 19 available draft");
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	const url = new URL("/reports", office.url);
	url.searchParams.set("q", "Issue 19");
	url.searchParams.set("status", "draft");
	url.searchParams.set("sourceKind", "report");
	url.searchParams.set("sourceId", "missing-report-id");
	await page.goto(url.toString());

	await expect(page.getByLabel("Search reports", { exact: true })).toHaveValue(
		"Issue 19",
	);
	await expect(page.getByLabel("Status", { exact: true })).toHaveValue("draft");
	await expect(page.locator(".report-reader").getByRole("alert")).toContainText(
		/report not found/i,
	);
	await expect(reportReaderHeading(page, existing.title)).toHaveCount(0);
	const currentUrl = new URL(page.url()).searchParams;
	expect(currentUrl.get("sourceKind")).toBe("report");
	expect(currentUrl.get("sourceId")).toBe("missing-report-id");
});
