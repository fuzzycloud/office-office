import { sourceSearch } from "../route-context";

const oneOf = <T extends string>(
	value: unknown,
	choices: readonly T[],
): T | undefined => (choices.includes(value as T) ? (value as T) : undefined);
const offset = (value: unknown) => {
	if ((typeof value !== "string" && typeof value !== "number") || value === "")
		return undefined;
	const number = Number(value);
	return Number.isSafeInteger(number) && number >= 0 && number <= 1_000_000
		? number
		: undefined;
};
export type AttentionSearch = ReturnType<typeof sourceSearch> & {
	scope?: "inbox" | "sent" | "all" | "activity";
	status?: "pending" | "claimed" | "acknowledged" | "dismissed" | "cancelled";
	notificationId?: string;
	offset?: number;
	activityOffset?: number;
	compose?: "notification";
};

/** Defaults belong to the view, so ordinary section links keep their clean URL. */
export function attentionSearch(
	search: Record<string, unknown>,
): AttentionSearch {
	return {
		...sourceSearch(search),
		scope: oneOf(search.scope, ["inbox", "sent", "all", "activity"] as const),
		status: oneOf(search.status, [
			"pending",
			"claimed",
			"acknowledged",
			"dismissed",
			"cancelled",
		] as const),
		notificationId:
			typeof search.notificationId === "string" && search.notificationId
				? search.notificationId.slice(0, 200)
				: undefined,
		offset: offset(search.offset),
		activityOffset: offset(search.activityOffset),
		compose: search.compose === "notification" ? "notification" : undefined,
	};
}
