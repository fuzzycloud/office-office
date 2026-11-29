import { expect, test } from "@playwright/test";
import {
	analyzeSchedule,
	createScheduleDraft,
	formatSchedule,
	resolveSchedule,
	resolveSchedulingZone,
} from "../src/social/time";

test("the supplied workspace zone determines wall time independently of the process or browser zone", () => {
	const instant = "2026-10-20T20:45:37.123Z";
	expect(createScheduleDraft(instant, "Asia/Kolkata")).toMatchObject({
		originalInstant: instant,
		originalLocal: "2026-10-21T02:15",
		local: "2026-10-21T02:15",
		zone: {
			requested: "Asia/Kolkata",
			timeZone: "Asia/Kolkata",
			fallback: false,
		},
	});
	expect(createScheduleDraft(instant, "America/New_York").local).toBe(
		"2026-10-20T16:45",
	);
	expect(createScheduleDraft(instant, "UTC").local).toBe("2026-10-20T20:45");
	const formatted = formatSchedule(
		instant,
		resolveSchedulingZone("Asia/Kolkata"),
		"en-GB",
	);
	expect(formatted).toContain("02:15");
	expect(formatted).toContain("Asia/Kolkata");
});

test("unchanged schedules preserve exact offset strings, fractions and the later repeated-hour instant", () => {
	for (const [instant, zone] of [
		["2026-10-21T02:15:37.123456789+05:30", "Asia/Kolkata"],
		["2026-11-01T06:30:37.123Z", "America/New_York"],
	]) {
		const draft = createScheduleDraft(instant, zone);
		expect(resolveSchedule(draft)).toEqual({ ok: true, instant });
		// Typing away and back without an occurrence choice must not round the original.
		expect(resolveSchedule({ ...draft, local: draft.originalLocal })).toEqual({
			ok: true,
			instant,
		});
	}
	const repeated = createScheduleDraft(
		"2026-11-01T06:30:37.123Z",
		"America/New_York",
	);
	expect(repeated.local).toBe("2026-11-01T01:30");
	expect(repeated.occurrence).toBeUndefined();
});

test("explicit unique-minute edits resolve to UTC using the frozen workspace zone", () => {
	const original = "2026-10-20T20:45:37.123Z";
	const draft = createScheduleDraft(original, "Asia/Kolkata");
	const edited = { ...draft, local: "2026-10-21T03:00" };
	expect(resolveSchedule(edited)).toEqual({
		ok: true,
		instant: "2026-10-20T21:30:00.000Z",
	});
	// Resolving another workspace's zone must not rebase this already-open draft.
	resolveSchedulingZone("America/New_York");
	expect(resolveSchedule(edited)).toEqual({
		ok: true,
		instant: "2026-10-20T21:30:00.000Z",
	});
	expect(draft).toMatchObject({
		originalInstant: original,
		originalLocal: "2026-10-21T02:15",
		local: "2026-10-21T02:15",
		zone: { timeZone: "Asia/Kolkata" },
	});
	expect(analyzeSchedule(edited.local, edited.zone)).toEqual({
		kind: "unique",
		instant: "2026-10-20T21:30:00.000Z",
	});
});

test("a new repeated-hour schedule requires an explicit earlier or later occurrence", () => {
	const draft = {
		...createScheduleDraft("", "America/New_York"),
		local: "2026-11-01T01:30",
	};
	expect(analyzeSchedule(draft.local, draft.zone)).toEqual({
		kind: "repeated",
		earlier: { instant: "2026-11-01T05:30:00.000Z", offset: "-04:00" },
		later: { instant: "2026-11-01T06:30:00.000Z", offset: "-05:00" },
	});
	expect(resolveSchedule(draft)).toMatchObject({
		ok: false,
		message: expect.any(String),
	});
	expect(resolveSchedule({ ...draft, occurrence: "earlier" })).toEqual({
		ok: true,
		instant: "2026-11-01T05:30:00.000Z",
	});
	expect(resolveSchedule({ ...draft, occurrence: "later" })).toEqual({
		ok: true,
		instant: "2026-11-01T06:30:00.000Z",
	});
});

test("explicit occurrence selection can reschedule an unchanged visible minute", () => {
	const draft = createScheduleDraft(
		"2026-11-01T06:30:37.123Z",
		"America/New_York",
	);
	expect(resolveSchedule({ ...draft, occurrence: "earlier" })).toEqual({
		ok: true,
		instant: "2026-11-01T05:30:00.000Z",
	});
	expect(resolveSchedule({ ...draft, occurrence: "later" })).toEqual({
		ok: true,
		instant: "2026-11-01T06:30:00.000Z",
	});
});

test("repeated wall-clock times display their distinct saved UTC offsets", () => {
	const zone = resolveSchedulingZone("America/New_York");
	expect(formatSchedule("2026-11-01T05:30:00Z", zone, "en-US")).toContain(
		"UTC-04:00",
	);
	expect(formatSchedule("2026-11-01T06:30:00Z", zone, "en-US")).toContain(
		"UTC-05:00",
	);
});

test("a DST gap is rejected rather than silently shifted even with an occurrence choice", () => {
	const draft = {
		...createScheduleDraft("", "America/New_York"),
		local: "2026-03-08T02:30",
	};
	expect(analyzeSchedule(draft.local, draft.zone)).toMatchObject({
		kind: "gap",
		message: expect.any(String),
	});
	for (const occurrence of [undefined, "earlier", "later"] as const) {
		expect(resolveSchedule({ ...draft, occurrence })).toMatchObject({
			ok: false,
			message: expect.any(String),
		});
	}
	expect(resolveSchedule({ ...draft, local: "2026-03-08T03:30" })).toEqual({
		ok: true,
		instant: "2026-03-08T07:30:00.000Z",
	});
	expect(draft.local).toBe("2026-03-08T02:30");
});

test("legacy unsupported zones expose a deterministic UTC fallback without changing the requested setting", () => {
	for (const requested of ["Sample/unsupported", ""]) {
		const zone = resolveSchedulingZone(requested);
		expect(zone).toEqual({ requested, timeZone: "UTC", fallback: true });
		const instant = "2026-10-20T20:45:37.123Z";
		const draft = createScheduleDraft(instant, requested);
		expect(draft.zone).toEqual(zone);
		expect(draft.local).toBe("2026-10-20T20:45");
		expect(resolveSchedule(draft)).toEqual({ ok: true, instant });
		expect(resolveSchedule({ ...draft, local: "2026-10-20T21:00" })).toEqual({
			ok: true,
			instant: "2026-10-20T21:00:00.000Z",
		});
		const formatted = formatSchedule(instant, zone, "en-GB");
		expect(formatted).toContain("20:45");
		expect(formatted).toContain("UTC");
	}
	expect(resolveSchedulingZone("UTC")).toEqual({
		requested: "UTC",
		timeZone: "UTC",
		fallback: false,
	});
});

test("invalid calendar dates and offset-bearing wall inputs never normalize into a schedule", () => {
	const zone = resolveSchedulingZone("UTC");
	for (const local of [
		"2026-02-29T10:15",
		"2028-02-30T10:15",
		"2026-13-01T10:15",
		"2026-10-20T24:15",
		"2026-10-20T10:15Z",
		"2026-10-20T10:15+05:30",
		"not-a-date",
	]) {
		expect(analyzeSchedule(local, zone)).toMatchObject({
			kind: "invalid",
			message: expect.any(String),
		});
		expect(
			resolveSchedule({ ...createScheduleDraft("", "UTC"), local }),
		).toMatchObject({ ok: false, message: expect.any(String) });
	}
	expect(analyzeSchedule("2028-02-29T10:15", zone)).toEqual({
		kind: "unique",
		instant: "2028-02-29T10:15:00.000Z",
	});
});

test("empty schedules can remain empty or explicitly clear an existing instant", () => {
	const empty = createScheduleDraft("", "UTC");
	expect(empty).toMatchObject({
		originalInstant: "",
		originalLocal: "",
		local: "",
	});
	expect(analyzeSchedule("", empty.zone)).toEqual({ kind: "empty" });
	expect(resolveSchedule(empty)).toEqual({ ok: true, instant: "" });
	expect(
		resolveSchedule({
			...createScheduleDraft("2026-10-20T20:45:37.123Z", "UTC"),
			local: "",
		}),
	).toEqual({ ok: true, instant: "" });
});

test("an invalid stored instant stays a recoverable error until explicitly replaced", () => {
	const draft = createScheduleDraft("not-a-saved-instant", "UTC");
	expect(resolveSchedule(draft)).toMatchObject({
		ok: false,
		message: expect.any(String),
	});
	expect(formatSchedule(draft.originalInstant, draft.zone, "en-GB")).toMatch(
		/unavailable|invalid/i,
	);
	expect(resolveSchedule({ ...draft, local: "2026-10-20T21:00" })).toEqual({
		ok: true,
		instant: "2026-10-20T21:00:00.000Z",
	});
});

test("fractional-offset zones and half-hour DST transitions use actual zone rules", () => {
	const kathmandu = resolveSchedulingZone("Asia/Kathmandu");
	expect(analyzeSchedule("2026-10-21T03:00", kathmandu)).toEqual({
		kind: "unique",
		instant: "2026-10-20T21:15:00.000Z",
	});
	const lordHowe = resolveSchedulingZone("Australia/Lord_Howe");
	expect(analyzeSchedule("2026-04-05T01:45", lordHowe)).toEqual({
		kind: "repeated",
		earlier: { instant: "2026-04-04T14:45:00.000Z", offset: "+11:00" },
		later: { instant: "2026-04-04T15:15:00.000Z", offset: "+10:30" },
	});
	expect(analyzeSchedule("2026-10-04T02:15", lordHowe)).toMatchObject({
		kind: "gap",
		message: expect.any(String),
	});
});
