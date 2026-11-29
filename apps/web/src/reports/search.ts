import { sourceSearch } from "../route-context";

export type ReportSearch = ReturnType<typeof sourceSearch> & {
	q?: string;
	status?: "draft" | "published";
	projectId?: string;
	groupBy?: "topic" | "period";
	offset?: number;
	create?: "report" | "edition";
	edit?: "report";
};

function queryText(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const encoder = new TextEncoder();
	let result = "";
	let bytes = 0;
	for (const character of value) {
		bytes += encoder.encode(character).length;
		if (bytes > 200) break;
		result += character;
	}
	return result || undefined;
}

/** Keep list state bounded and optional; report bodies are never URL state. */
export function reportSearch(search: Record<string, unknown>): ReportSearch {
	const offset = Number(search.offset);
	return {
		...sourceSearch(search),
		q: queryText(search.q),
		status:
			search.status === "draft" || search.status === "published"
				? search.status
				: undefined,
		projectId:
			typeof search.projectId === "string" && search.projectId
				? search.projectId.slice(0, 200)
				: undefined,
		groupBy:
			search.groupBy === "topic" || search.groupBy === "period"
				? search.groupBy
				: undefined,
		offset:
			Number.isSafeInteger(offset) && offset > 0 && offset <= 0xffff_ffff
				? offset
				: undefined,
		create:
			search.create === "report" || search.create === "edition"
				? search.create
				: undefined,
		edit: search.edit === "report" ? "report" : undefined,
	};
}
