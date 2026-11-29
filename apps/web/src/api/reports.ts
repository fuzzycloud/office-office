import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	DecideReportReviewRequestSchema,
	GetReportRequestSchema,
	GetReportReviewContextRequestSchema,
	ListReportReviewsRequestSchema,
	ListReportsRequestSchema,
	type OfficeService,
	ReportSchema,
	RequestReportReviewRequestSchema,
	SaveReportRequestSchema,
} from "../gen/office/v1/office_pb";
import type { Report } from "./types";

export function createReportsApi(client: Client<typeof OfficeService>) {
	async function listReports(
		input: {
			query: string;
			status: string;
			projectId?: string;
			groupBy?: "topic" | "period";
			pageSize: number;
			offset: number;
		},
		options?: CallOptions,
	) {
		return client.listReports(
			create(ListReportsRequestSchema, {
				...input,
				projectId: input.projectId ?? "",
			}),
			options,
		);
	}

	async function getReport(id: string, revision = 0, options?: CallOptions) {
		const response = await client.getReport(
			create(GetReportRequestSchema, { id, revision }),
			options,
		);
		if (!response.report)
			throw new Error("The report response is missing its report.");
		return response.report;
	}

	async function getReportReviewContext(
		reportId: string,
		reportRevision = 0,
		options?: CallOptions,
	) {
		const response = await client.getReportReviewContext(
			create(GetReportReviewContextRequestSchema, { reportId, reportRevision }),
			options,
		);
		if (
			response.reportId !== reportId ||
			!response.reportRevision ||
			response.latestRevision < response.reportRevision ||
			response.reportRevision !== (reportRevision || response.latestRevision) ||
			(response.canRequestReview &&
				response.reportRevision !== response.latestRevision)
		)
			throw new Error(
				"The review context does not match the selected report revision.",
			);
		return response;
	}

	async function saveReport(
		report: Omit<Report, "$typeName" | "sources"> & {
			sources: Array<{ title: string; url: string }>;
		},
		expectedRevision: number,
		options?: CallOptions,
	) {
		const response = await client.saveReport(
			create(SaveReportRequestSchema, {
				report: create(ReportSchema, report),
				expectedRevision,
			}),
			options,
		);
		if (!response.report?.id || !response.report.revision)
			throw new Error("The save response is missing its report.");
		if (report.id && response.report.id !== report.id)
			throw new Error("The save response returned a different report.");
		if (response.report.revision < expectedRevision)
			throw new Error("The save response returned an older report revision.");
		return response.report;
	}

	async function listReportReviews(reportId: string, options?: CallOptions) {
		return client.listReportReviews(
			create(ListReportReviewsRequestSchema, { reportId }),
			options,
		);
	}

	async function requestReportReview(
		reportId: string,
		reportRevision: number,
		reviewerIds: string[],
		requestId: string,
		note: string,
		options?: CallOptions,
	) {
		const response = await client.requestReportReview(
			create(RequestReportReviewRequestSchema, {
				reportId,
				reportRevision,
				reviewerIds,
				requestId,
				note,
			}),
			options,
		);
		const expected = new Set(reviewerIds);
		const confirmed = new Set(
			response.reviews.map((review) => review.reviewerId),
		);
		if (
			!expected.size ||
			!reportRevision ||
			response.reviews.length !== expected.size ||
			confirmed.size !== expected.size ||
			new Set(response.reviews.map((review) => review.id)).size !==
				expected.size ||
			response.reviews.some(
				(review) =>
					!review.id ||
					review.revision !== 1 ||
					review.requestId !== requestId ||
					review.note !== note ||
					review.reportId !== reportId ||
					review.reportRevision !== reportRevision ||
					!expected.has(review.reviewerId) ||
					!["pending", "approved", "changes_requested", "cancelled"].includes(
						review.status,
					),
			)
		)
			throw new Error(
				"The review response is missing the requested review receipts.",
			);
		return response;
	}

	async function decideReportReview(
		reviewId: string,
		expectedRevision: number,
		status: string,
		note: string,
		options?: CallOptions,
	) {
		const response = await client.decideReportReview(
			create(DecideReportReviewRequestSchema, {
				reviewId,
				expectedRevision,
				status,
				note,
			}),
			options,
		);
		if (
			!response.review ||
			response.review.id !== reviewId ||
			response.review.status !== status ||
			response.review.revision !== expectedRevision + 1 ||
			response.review.note !== note ||
			!response.review.reportRevision
		)
			throw new Error(
				"The decision response does not confirm the selected review.",
			);
		return { ...response, review: response.review };
	}
	return {
		listReports,
		getReport,
		getReportReviewContext,
		saveReport,
		listReportReviews,
		requestReportReview,
		decideReportReview,
	};
}
