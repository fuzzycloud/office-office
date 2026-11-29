export const kinds = [
	["notice", "Notice"],
	["response_request", "Response request"],
	["work_request", "Work request"],
	["review_request", "Review request"],
	["blocker", "Blocker"],
] as const;
export const statuses = [
	"pending",
	"claimed",
	"acknowledged",
	"dismissed",
	"cancelled",
] as const;
export const label = (value: string) => value.replaceAll("_", " ");
export const time = (value: bigint) =>
	new Intl.DateTimeFormat(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(new Date(Number(value) * 1000));
