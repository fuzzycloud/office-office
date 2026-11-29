import { create } from "@bufbuild/protobuf";
import { expect, test } from "@playwright/test";
import type { ScheduledPost } from "../src/api";
import {
	MemberSchema,
	SocialConnectionSchema,
} from "../src/gen/office/v1/office_pb";
import { matchesPostSearch, postGroups } from "../src/social/queue";
import { socialSearch } from "../src/social/search";
import { formatSchedule, resolveSchedulingZone } from "../src/social/time";

const connections = [
	create(SocialConnectionSchema, {
		id: "channel-a",
		name: "Sample studio feed",
		platform: "LinkedIn",
		demo: true,
		status: "disconnected",
	}),
	create(SocialConnectionSchema, {
		id: "channel-b",
		name: "Sample product updates",
		platform: "Mastodon",
		demo: false,
		status: "disconnected",
	}),
];
const members = [
	create(MemberSchema, {
		id: "writer-a",
		name: "Sample researcher",
		role: "manager",
		status: "active",
		kind: "human",
	}),
];
const context = { connections, members };
const zone = resolveSchedulingZone("Asia/Kolkata");
const grouping = {
	...context,
	zone,
	view: "schedule" as const,
	locale: "en-GB",
};
function post(id: string, changes: Partial<ScheduledPost> = {}): ScheduledPost {
	return {
		id,
		connectionId: "channel-a",
		authorId: "writer-a",
		content: "Sample launch findings",
		status: "draft",
		scheduledAt: "",
		revision: 1,
		...changes,
	};
}

test("social URLs retain only bounded filters and exact record workflow selectors without defaults or draft bodies", () => {
	expect(JSON.stringify(socialSearch({}))).toBe("{}");
	expect(
		socialSearch({
			q: "launch",
			status: "needs_review",
			connectionId: "channel-a",
			view: "schedule",
			create: "post",
			edit: "post",
			sourceKind: "post",
			sourceId: "post-a",
			revision: "3",
			content: "Private unsaved draft",
			scheduledAt: "2026-10-20T20:45Z",
			token: "secret",
			password: "secret",
		}),
	).toEqual({
		q: "launch",
		status: "needs_review",
		connectionId: "channel-a",
		view: "schedule",
		create: "post",
		edit: "post",
		sourceKind: "post",
		sourceId: "post-a",
		revision: 3,
	});
	const rejected = socialSearch({
		q: "x".repeat(250),
		connectionId: "c".repeat(250),
		status: "published",
		view: "queue",
		create: "customer",
		edit: "profile",
		offset: 100,
		body: "private",
		authorId: "someone",
		credentials: { token: "secret" },
	});
	expect(rejected.q).toBe("x".repeat(200));
	expect(rejected.connectionId).toBe("c".repeat(200));
	expect(JSON.parse(JSON.stringify(rejected))).toEqual({
		q: "x".repeat(200),
		connectionId: "c".repeat(200),
	});
	for (const status of ["draft", "queued", "needs_review"])
		expect(socialSearch({ status }).status).toBe(status);
	expect(
		JSON.stringify(
			socialSearch({ q: [], connectionId: 42, status: {}, revision: -1 }),
		),
	).toBe("{}");
});

test("post search matches real content, channel name/platform and writer name, then applies exact filters", () => {
	const sample = post("post-a");
	for (const q of [" FINDINGS ", "studio", "linkedin", "RESEARCHER"])
		expect(matchesPostSearch(sample, socialSearch({ q }), context)).toBe(true);
	expect(
		matchesPostSearch(sample, socialSearch({ q: "Mastodon" }), context),
	).toBe(false);
	expect(
		matchesPostSearch(sample, socialSearch({ status: "queued" }), context),
	).toBe(false);
	expect(
		matchesPostSearch(
			sample,
			socialSearch({ connectionId: "channel-b" }),
			context,
		),
	).toBe(false);
	expect(
		matchesPostSearch(
			sample,
			socialSearch({ q: "studio", status: "draft", connectionId: "channel-a" }),
			context,
		),
	).toBe(true);
	// A selected exact channel is never silently replaced with the first known channel.
	expect(
		matchesPostSearch(
			sample,
			socialSearch({ connectionId: "missing-channel" }),
			context,
		),
	).toBe(false);
	expect(
		matchesPostSearch(
			post("missing", { connectionId: "missing-channel" }),
			socialSearch({ q: "studio" }),
			context,
		),
	).toBe(false);
});

test("queue view preserves RPC order and builds metadata from actual referenced records", () => {
	const rows = [
		post("late", { scheduledAt: "2026-10-22T20:00:00Z" }),
		post("early", { scheduledAt: "2026-10-20T20:00:00Z" }),
	];
	const original = structuredClone(rows);
	const groups = postGroups(rows, { ...grouping, view: "queue" });
	expect(
		groups.flatMap((group) => group.rows.map((row) => row.post.id)),
	).toEqual(["late", "early"]);
	expect(groups[0].rows[0]).toMatchObject({
		post: rows[0],
		channelName: "Sample studio feed",
		platform: "LinkedIn",
		authorName: "Sample researcher",
		sample: true,
		schedule: formatSchedule(rows[0].scheduledAt, zone, "en-GB"),
	});
	expect(rows).toEqual(original);
	expect(postGroups([], { ...grouping, view: "queue" })).toEqual([]);
});

test("schedule grouping uses workspace midnight, chronological instants and stable IDs without mutating inputs", () => {
	const rows = [
		post("tie-b", { scheduledAt: "2026-10-20T19:00:00Z" }),
		post("tomorrow", { scheduledAt: "2026-10-21T19:00:00Z" }),
		post("before-midnight", { scheduledAt: "2026-10-20T18:29:00Z" }),
		post("tie-a", { scheduledAt: "2026-10-21T00:30:00+05:30" }),
		post("after-midnight", { scheduledAt: "2026-10-20T18:30:00Z" }),
	];
	const original = structuredClone(rows);
	const groups = postGroups(rows, grouping);
	expect(groups.map((group) => group.key)).toEqual([
		"2026-10-20",
		"2026-10-21",
		"2026-10-22",
	]);
	expect(groups.map((group) => group.rows.map((row) => row.post.id))).toEqual([
		["before-midnight"],
		["after-midnight", "tie-a", "tie-b"],
		["tomorrow"],
	]);
	expect(groups.every((group) => !!group.label)).toBe(true);
	expect(rows).toEqual(original);
	expect(postGroups([], grouping)).toEqual([]);
});

test("unscheduled and invalid schedules remain explicit separate trailing groups", () => {
	const rows = [
		post("invalid", { scheduledAt: "not-an-instant" }),
		post("unscheduled"),
		post("scheduled", { scheduledAt: "2026-10-20T20:00:00Z" }),
	];
	const groups = postGroups(rows, grouping);
	expect(groups.map((group) => group.key)).toEqual([
		"2026-10-21",
		"no-schedule",
		"invalid-schedule",
	]);
	expect(groups.map((group) => group.rows.map((row) => row.post.id))).toEqual([
		["scheduled"],
		["unscheduled"],
		["invalid"],
	]);
	expect(groups[1].label).toMatch(/no schedule|unscheduled/i);
	expect(groups[2].label).toMatch(/invalid|unavailable/i);
	expect(groups[1].rows[0].schedule).toMatch(/no schedule|unscheduled/i);
	expect(groups[2].rows[0].schedule).toMatch(/invalid|unavailable/i);
});

test("missing channel or writer labels stay honest and never borrow unrelated member or channel data", () => {
	const missing = post("missing", {
		connectionId: "missing-channel",
		authorId: "missing-writer",
	});
	const row = postGroups([missing], { ...grouping, view: "queue" })[0].rows[0];
	expect(row.post).toEqual(missing);
	expect(row.channelName).toMatch(/unknown|unavailable|missing|unassigned/i);
	expect(row.platform).not.toBe("LinkedIn");
	expect(row.authorName).toMatch(/unknown|unavailable|missing|former/i);
	expect(row.sample).toBe(false);
	const real = postGroups([post("real", { connectionId: "channel-b" })], {
		...grouping,
		view: "queue",
	})[0].rows[0];
	expect(real).toMatchObject({
		channelName: "Sample product updates",
		platform: "Mastodon",
		sample: false,
	});
});
