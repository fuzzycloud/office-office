import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	DecideReportReviewRequestSchema,
	GetReportRequestSchema,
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
		if (!response.report)
			throw new Error("The save response is missing its report.");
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
		return client.requestReportReview(
			create(RequestReportReviewRequestSchema, {
				reportId,
				reportRevision,
				reviewerIds,
				requestId,
				note,
			}),
			options,
		);
	}

	async function decideReportReview(
		reviewId: string,
		expectedRevision: number,
		status: string,
		note: string,
		options?: CallOptions,
	) {
		return client.decideReportReview(
			create(DecideReportReviewRequestSchema, {
				reviewId,
				expectedRevision,
				status,
				note,
			}),
			options,
		);
	}
	return {
		listReports,
		getReport,
		saveReport,
		listReportReviews,
		requestReportReview,
		decideReportReview,
	};
}
