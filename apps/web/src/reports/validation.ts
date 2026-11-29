import { safeReportUrl } from "./Body";
import type { ReportDraft } from "./draft";

export type ReportField = keyof ReportDraft | "sourceTitle" | "sourceUrl";
export type ReportValidationError = { field: ReportField; message: string };
export const textBytes = (value: string) =>
	new TextEncoder().encode(value).length;

export function validateReportDraft(
	draft: ReportDraft,
): ReportValidationError | undefined {
	if (!draft.title.trim())
		return { field: "title", message: "Enter a report title." };
	for (const [field, limit, label] of [
		["title", 160, "Report title"],
		["summary", 2000, "Short summary"],
		["body", 200_000, "Report content"],
		["topic", 120, "Topic"],
		["period", 80, "Reporting period"],
	] as const) {
		if (textBytes(draft[field]) > limit)
			return {
				field,
				message: `${label} must be ${limit.toLocaleString()} bytes or fewer.`,
			};
	}
	if (draft.status === "published" && !draft.body.trim())
		return { field: "body", message: "A published report needs content." };
	if (draft.sources.length > 30)
		return { field: "sources", message: "A report can have up to 30 sources." };
	if (
		draft.sources.some(
			(source) =>
				!source.title.trim() ||
				textBytes(source.title) > 200 ||
				textBytes(source.url) > 2048 ||
				!safeReportUrl(source.url),
		)
	)
		return {
			field: "sources",
			message:
				"Each source needs a title of at most 200 bytes and an HTTP or HTTPS URL without credentials, up to 2048 bytes.",
		};
	return undefined;
}
