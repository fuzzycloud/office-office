import { sourceSearch } from "../route-context";

export type FileSearch = ReturnType<typeof sourceSearch> & {
	view?: "gallery";
	q?: string;
	category?: "projects" | "reports" | "profile";
	projectId?: string;
	upload?: "file";
};

/** Files and Gallery share filters and exact selection without serializing drafts. */
export function fileSearch(search: Record<string, unknown>): FileSearch {
	return {
		...sourceSearch(search),
		view: search.view === "gallery" ? "gallery" : undefined,
		q:
			typeof search.q === "string" && search.q
				? search.q.slice(0, 200)
				: undefined,
		category:
			search.category === "projects" ||
			search.category === "reports" ||
			search.category === "profile"
				? search.category
				: undefined,
		projectId:
			typeof search.projectId === "string" && search.projectId
				? search.projectId.slice(0, 200)
				: undefined,
		upload: search.upload === "file" ? "file" : undefined,
	};
}
