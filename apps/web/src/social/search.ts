import { sourceSearch } from "../route-context";

export type SocialSearch = ReturnType<typeof sourceSearch> & {
	q?: string;
	status?: "draft" | "queued" | "needs_review";
	connectionId?: string;
	view?: "schedule";
	create?: "post";
	edit?: "post";
};

/** Navigation stores selectors only; content, credentials and schedule drafts stay local. */
export function socialSearch(search: Record<string, unknown>): SocialSearch {
	return {
		...sourceSearch(search),
		q:
			typeof search.q === "string" && search.q
				? search.q.slice(0, 200)
				: undefined,
		status:
			search.status === "draft" ||
			search.status === "queued" ||
			search.status === "needs_review"
				? search.status
				: undefined,
		connectionId:
			typeof search.connectionId === "string" && search.connectionId
				? search.connectionId.slice(0, 200)
				: undefined,
		view: search.view === "schedule" ? "schedule" : undefined,
		create: search.create === "post" ? "post" : undefined,
		edit: search.edit === "post" ? "post" : undefined,
	};
}
