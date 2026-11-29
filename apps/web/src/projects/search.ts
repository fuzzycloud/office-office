import { sourceSearch } from "../route-context";

const bounded = (value: unknown, length = 200) =>
	typeof value === "string" && value ? value.slice(0, length) : undefined;
const oneOf = <T extends string>(
	value: unknown,
	choices: readonly T[],
): T | undefined => (choices.includes(value as T) ? (value as T) : undefined);

/** Only known, bounded workflow selectors cross navigation boundaries. */
export type ProjectSearch = ReturnType<typeof sourceSearch> & {
	projectId?: string;
	boardId?: string;
	view?: "list" | "board";
	q?: string;
	owner?: string;
	priority?: "low" | "medium" | "high" | "urgent";
	status?: "active" | "on_hold" | "completed" | "archived";
	create?: "project";
};
export function projectSearch(search: Record<string, unknown>): ProjectSearch {
	return {
		...sourceSearch(search),
		projectId: bounded(search.projectId),
		boardId: bounded(search.boardId),
		view: oneOf(search.view, ["list", "board"] as const),
		q: bounded(search.q, 300),
		owner: bounded(search.owner),
		priority: oneOf(search.priority, [
			"low",
			"medium",
			"high",
			"urgent",
		] as const),
		status: oneOf(search.status, [
			"active",
			"on_hold",
			"completed",
			"archived",
		] as const),
		create: search.create === "project" ? ("project" as const) : undefined,
	};
}
