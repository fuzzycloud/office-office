import type { Member } from "../api";
import { sourceSearch } from "../route-context";

export function matchesMemberQuery(member: Member, query = ""): boolean {
	return `${member.name} ${member.email} ${member.jobTitle} ${member.department} ${member.bio} ${member.role} ${member.kind} ${member.status}`
		.toLocaleLowerCase()
		.includes(query.trim().toLocaleLowerCase());
}

const oneOf = <T extends string>(value: unknown, choices: readonly T[]) =>
	choices.includes(value as T) ? (value as T) : undefined;

export type TeamSearch = ReturnType<typeof sourceSearch> & {
	q?: string;
	kind?: "human" | "agent";
	role?: "admin" | "manager" | "member" | "viewer";
	status?: "active" | "inactive" | "pending";
	create?: "member";
	edit?: "member" | "profile";
};

/** Keep defaults in the view and admit only bounded workflow selectors. */
export function teamSearch(search: Record<string, unknown>): TeamSearch {
	return {
		...sourceSearch(search),
		q:
			typeof search.q === "string" && search.q
				? search.q.slice(0, 200)
				: undefined,
		kind: oneOf(search.kind, ["human", "agent"] as const),
		role: oneOf(search.role, ["admin", "manager", "member", "viewer"] as const),
		status: oneOf(search.status, ["active", "inactive", "pending"] as const),
		create: search.create === "member" ? "member" : undefined,
		edit: oneOf(search.edit, ["member", "profile"] as const),
	};
}
