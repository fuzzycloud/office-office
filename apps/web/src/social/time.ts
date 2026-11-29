import { Temporal } from "@js-temporal/polyfill";

export type SchedulingZone = {
	requested: string;
	timeZone: string;
	fallback: boolean;
};
export type Occurrence = "earlier" | "later";
export type ScheduleDraft = {
	originalInstant: string;
	originalLocal: string;
	local: string;
	zone: SchedulingZone;
	occurrence?: Occurrence;
};
type ScheduleChoice = { instant: string; offset: string };
export type ScheduleAnalysis =
	| { kind: "empty" }
	| { kind: "invalid"; message: string }
	| { kind: "gap"; message: string }
	| { kind: "unique"; instant: string }
	| { kind: "repeated"; earlier: ScheduleChoice; later: ScheduleChoice };
export type ScheduleResult =
	| { ok: true; instant: string }
	| { ok: false; message: string };

/** Invalid legacy settings use an explicit, deterministic fallback, never the host zone. */
export function resolveSchedulingZone(requested: string): SchedulingZone {
	try {
		// Validate named zones using the same platform data used for display.
		new Intl.DateTimeFormat("en", { timeZone: requested });
		Temporal.Instant.from("2000-01-01T00:00:00Z").toZonedDateTimeISO(requested);
		return { requested, timeZone: requested, fallback: false };
	} catch {
		return { requested, timeZone: "UTC", fallback: true };
	}
}

/** Capture once when opening an editor; refreshing workspace settings must not rebase it. */
export function createScheduleDraft(
	originalInstant: string,
	requestedZone: string,
): ScheduleDraft {
	const zone = resolveSchedulingZone(requestedZone);
	let originalLocal = "";
	if (originalInstant) {
		try {
			originalLocal = Temporal.Instant.from(originalInstant)
				.toZonedDateTimeISO(zone.timeZone)
				.toPlainDateTime()
				.toString({ smallestUnit: "minute", roundingMode: "trunc" });
		} catch {
			// Keep the original invalid value so submitting an untouched draft cannot erase it.
		}
	}
	return { originalInstant, originalLocal, local: originalLocal, zone };
}

function choice(value: Temporal.ZonedDateTime): ScheduleChoice {
	return {
		instant: value.toInstant().toString({ fractionalSecondDigits: 3 }),
		offset: value.offset,
	};
}

/** Invert a wall-clock minute without allowing Temporal's default DST gap shifting. */
export function analyzeSchedule(
	local: string,
	zone: SchedulingZone,
): ScheduleAnalysis {
	if (!local) return { kind: "empty" };
	if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))
		return {
			kind: "invalid",
			message: "Enter a valid scheduled date and time.",
		};
	try {
		const plain = Temporal.PlainDateTime.from(local, { overflow: "reject" });
		if (plain.year < 1)
			return {
				kind: "invalid",
				message: "Enter a scheduled year from 0001 onward.",
			};
		const earlier = plain.toZonedDateTime(zone.timeZone, {
			disambiguation: "earlier",
		});
		const later = plain.toZonedDateTime(zone.timeZone, {
			disambiguation: "later",
		});
		const earlierMatches = earlier.toPlainDateTime().equals(plain);
		const laterMatches = later.toPlainDateTime().equals(plain);
		if (!earlierMatches && !laterMatches)
			return {
				kind: "gap",
				message: `This time does not exist in ${zone.timeZone} because the clocks move forward. Choose another time.`,
			};
		if (
			earlierMatches &&
			laterMatches &&
			earlier.epochNanoseconds !== later.epochNanoseconds
		)
			return {
				kind: "repeated",
				earlier: choice(earlier),
				later: choice(later),
			};
		return {
			kind: "unique",
			instant: choice(earlierMatches ? earlier : later).instant,
		};
	} catch {
		return {
			kind: "invalid",
			message: "Enter a valid scheduled date and time.",
		};
	}
}

export function resolveSchedule(draft: ScheduleDraft): ScheduleResult {
	if (draft.local === draft.originalLocal && !draft.occurrence) {
		try {
			if (draft.originalInstant) Temporal.Instant.from(draft.originalInstant);
			return { ok: true, instant: draft.originalInstant };
		} catch {
			return {
				ok: false,
				message:
					"The saved scheduled time is invalid. Choose a replacement time or explicitly clear the schedule.",
			};
		}
	}
	const analysis = analyzeSchedule(draft.local, draft.zone);
	switch (analysis.kind) {
		case "empty":
			return { ok: true, instant: "" };
		case "invalid":
		case "gap":
			return { ok: false, message: analysis.message };
		case "unique":
			return { ok: true, instant: analysis.instant };
		case "repeated":
			return draft.occurrence
				? { ok: true, instant: analysis[draft.occurrence].instant }
				: {
						ok: false,
						message: `This time occurs twice in ${draft.zone.timeZone}. Choose the earlier or later occurrence.`,
					};
	}
}

/** Display only: never parse this locale-dependent text back into an instant. */
export function formatSchedule(
	instant: string,
	zone: SchedulingZone,
	locale: string,
): string {
	if (!instant) return `No schedule · ${zone.timeZone}`;
	try {
		const saved = Temporal.Instant.from(instant);
		const date = new Date(saved.epochMilliseconds);
		const offset = saved.toZonedDateTimeISO(zone.timeZone).offset;
		const text = new Intl.DateTimeFormat(locale, {
			timeZone: zone.timeZone,
			dateStyle: "medium",
			timeStyle: "short",
		}).format(date);
		return `${text} · ${zone.timeZone} (UTC${offset === "+00:00" ? "" : offset})`;
	} catch {
		return `Scheduled time unavailable · ${zone.timeZone}`;
	}
}
