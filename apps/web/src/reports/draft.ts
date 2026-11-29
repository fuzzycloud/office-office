import type { Report } from "../api";

export type ReportDraft = Omit<Report, "$typeName" | "sources"> & {
	sources: Array<{ title: string; url: string }>;
};

export function draftFromReport(report: Report): ReportDraft {
	return {
		id: report.id,
		title: report.title,
		summary: report.summary,
		body: report.body,
		kind: report.kind,
		status: report.status,
		topic: report.topic,
		period: report.period,
		projectId: report.projectId,
		taskId: report.taskId,
		authorId: report.authorId,
		authorName: report.authorName,
		createdAt: report.createdAt,
		updatedAt: report.updatedAt,
		updatedBy: report.updatedBy,
		revision: report.revision,
		sources: report.sources.map(({ title, url }) => ({ title, url })),
	};
}

export function newReportDraft(
	authorId: string,
	edition?: Report,
): ReportDraft {
	return {
		id: "",
		title: edition?.title ?? "",
		summary: edition?.summary ?? "",
		body: "",
		kind: edition?.kind ?? "research",
		status: "draft",
		topic: edition?.topic ?? "",
		period: edition?.period ?? "",
		projectId: "",
		taskId: "",
		authorId,
		authorName: "",
		createdAt: 0n,
		updatedAt: 0n,
		updatedBy: "",
		revision: 0,
		sources: [],
	};
}

/** Compare editable content only; refreshed audit fields cannot silently rebase a draft. */
export function reportDraftFingerprint(draft: ReportDraft): string {
	return JSON.stringify([
		draft.title,
		draft.summary,
		draft.body,
		draft.kind,
		draft.status,
		draft.topic,
		draft.period,
		draft.projectId,
		draft.taskId,
		draft.sources,
	]);
}
