import { sourceSearch } from "../route-context";

export type CustomerSearch = ReturnType<typeof sourceSearch> & {
	q?: string;
	status?: "lead" | "active" | "inactive";
	owner?: string;
	create?: "customer";
	edit?: "customer";
};

/** Preserve known source links and bound optional customer workflow selectors. */
export function customerSearch(
	search: Record<string, unknown>,
): CustomerSearch {
	return {
		...sourceSearch(search),
		q:
			typeof search.q === "string" && search.q
				? search.q.slice(0, 200)
				: undefined,
		status:
			search.status === "lead" ||
			search.status === "active" ||
			search.status === "inactive"
				? search.status
				: undefined,
		owner:
			typeof search.owner === "string" && search.owner
				? search.owner.slice(0, 200)
				: undefined,
		create: search.create === "customer" ? "customer" : undefined,
		edit: search.edit === "customer" ? "customer" : undefined,
	};
}
