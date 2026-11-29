import { expect, test } from "@playwright/test";
import { attentionSearch } from "../src/notifications/search";

test("attention URLs keep known selectors without inserting default state", () => {
	expect(attentionSearch({})).toEqual({
		sourceKind: undefined,
		sourceId: undefined,
		revision: undefined,
		scope: undefined,
		status: undefined,
		notificationId: undefined,
		offset: undefined,
		activityOffset: undefined,
		compose: undefined,
	});
	expect(
		attentionSearch({
			scope: "sent",
			status: "claimed",
			notificationId: "n1",
			offset: "20",
			activityOffset: 40,
			compose: "notification",
			sourceKind: "report",
			sourceId: "r1",
			revision: "3",
		}),
	).toEqual({
		scope: "sent",
		status: "claimed",
		notificationId: "n1",
		offset: 20,
		activityOffset: 40,
		compose: "notification",
		sourceKind: "report",
		sourceId: "r1",
		revision: 3,
	});
});
test("attention URL parsing bounds IDs and pagination and rejects invalid filters", () => {
	const value = attentionSearch({
		scope: "secret",
		status: "running",
		notificationId: "n".repeat(500),
		offset: -1,
		activityOffset: 1.5,
		compose: true,
		sourceKind: ["task"],
		revision: -1,
	});
	expect(value.scope).toBeUndefined();
	expect(value.status).toBeUndefined();
	expect(value.notificationId).toHaveLength(200);
	expect(value.offset).toBeUndefined();
	expect(value.activityOffset).toBeUndefined();
	expect(value.compose).toBeUndefined();
	expect(value.sourceKind).toBeUndefined();
	expect(value.revision).toBeUndefined();
	for (const offset of [true, "", [], {}, Number.MAX_SAFE_INTEGER, Number.NaN])
		expect(attentionSearch({ offset }).offset).toBeUndefined();
	expect(attentionSearch({ offset: 0, activityOffset: 1000000 }).offset).toBe(
		0,
	);
	expect(
		attentionSearch({ offset: 0, activityOffset: 1000000 }).activityOffset,
	).toBe(1000000);
});
