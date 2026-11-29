import { create } from "@bufbuild/protobuf";
import { createRouterTransport } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { createOfficeClient } from "../src/api/client";
import { OfficeService, ReportSchema } from "../src/gen/office/v1/office_pb";

test("review context preserves exact selectors and rejects mismatched or unusable context", async () => {
	let response = {
		reportId: "report-1",
		reportRevision: 2,
		latestRevision: 3,
		canRequestReview: false,
		eligibleReviewerIds: [] as string[],
		unavailableReason: "Open the latest revision before requesting review.",
	};
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getReportReviewContext: (request) => {
					expect(request.reportId).toBe("report-1");
					return response;
				},
			}),
		),
	);
	expect(await api.getReportReviewContext("report-1", 2)).toMatchObject(
		response,
	);
	for (const invalid of [
		{ ...response, reportId: "another-report" },
		{ ...response, reportRevision: 1 },
		{ ...response, latestRevision: 1 },
		{ ...response, reportRevision: 0 },
	]) {
		response = invalid;
		await expect
			.soft(api.getReportReviewContext("report-1", 2))
			.rejects.toThrow();
	}
	response = {
		...response,
		reportId: "report-1",
		reportRevision: 2,
		latestRevision: 3,
	};
	await expect.soft(api.getReportReviewContext("report-1")).rejects.toThrow();
});

test("report saves require the actual report identity and retain valid no-op receipts", async () => {
	const submitted = create(ReportSchema, {
		id: "report-1",
		title: "Sample report",
		revision: 2,
	});
	let saved = { id: "another-report", revision: 3 };
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveReport: () => ({ report: saved }),
			}),
		),
	);
	await expect.soft(api.saveReport(submitted, 2)).rejects.toThrow();
	saved = { id: "report-1", revision: 0 };
	await expect.soft(api.saveReport(submitted, 2)).rejects.toThrow();
	saved = { id: "report-1", revision: 2 };
	expect(await api.saveReport(submitted, 2)).toMatchObject(saved);
});

test("review request receipts must identify every requested reviewer and exact revision", async () => {
	let reviews = [
		{
			id: "review-1",
			reportId: "report-1",
			reportRevision: 2,
			reviewerId: "other",
			status: "pending",
			revision: 1,
			requestId: "intent-1",
			note: "Sample note",
		},
	];
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				requestReportReview: () => ({ reviews }),
			}),
		),
	);
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews = [];
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews = [
		{
			id: "review-1",
			reportId: "report-1",
			reportRevision: 1,
			reviewerId: "reviewer-1",
			status: "pending",
			revision: 1,
			requestId: "intent-1",
			note: "Sample note",
		},
	];
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews[0].reportRevision = 0;
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				0,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews[0].reportRevision = 2;
	reviews[0].revision = 0;
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews[0].revision = 1;
	reviews[0].requestId = "another-intent";
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews[0].requestId = "intent-1";
	reviews[0].note = "Another note";
	await expect
		.soft(
			api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			),
		)
		.rejects.toThrow();
	reviews[0].note = "Sample note";
	expect(
		(
			await api.requestReportReview(
				"report-1",
				2,
				["reviewer-1"],
				"intent-1",
				"Sample note",
			)
		).reviews,
	).toMatchObject(reviews);
});

test("review decision receipts cannot dismiss another review or claim a different decision", async () => {
	let review:
		| {
				id: string;
				reportRevision: number;
				revision: number;
				status: string;
				note: string;
		  }
		| undefined = {
		id: "other-review",
		reportRevision: 2,
		revision: 2,
		status: "approved",
		note: "Sample decision",
	};
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				decideReportReview: () => ({ review }),
			}),
		),
	);
	await expect
		.soft(api.decideReportReview("review-1", 1, "approved", "Sample decision"))
		.rejects.toThrow();
	review = { ...review, id: "review-1", status: "cancelled" };
	await expect
		.soft(api.decideReportReview("review-1", 1, "approved", "Sample decision"))
		.rejects.toThrow();
	review.status = "approved";
	review.revision = 1;
	await expect
		.soft(api.decideReportReview("review-1", 1, "approved", "Sample decision"))
		.rejects.toThrow();
	review.revision = 2;
	review.note = "Another decision";
	await expect
		.soft(api.decideReportReview("review-1", 1, "approved", "Sample decision"))
		.rejects.toThrow();
	review.note = "Sample decision";
	expect(
		(await api.decideReportReview("review-1", 1, "approved", "Sample decision"))
			.review,
	).toMatchObject(review);
	review = undefined;
	await expect
		.soft(api.decideReportReview("review-1", 1, "approved", "Sample decision"))
		.rejects.toThrow();
});

test("file deletion requires a receipt for the selected file with soft deletion confirmed", async () => {
	let file = { id: "other-file", deleted: true, revision: 2 };
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				deleteFile: () => ({ file }),
			}),
		),
	);
	await expect.soft(api.deleteFile("file-1", 1)).rejects.toThrow();
	file = { id: "file-1", deleted: false, revision: 2 };
	await expect.soft(api.deleteFile("file-1", 1)).rejects.toThrow();
	file.deleted = true;
	expect((await api.deleteFile("file-1", 1)).file).toMatchObject(file);
});
