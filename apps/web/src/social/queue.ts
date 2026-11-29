import { Temporal } from "@js-temporal/polyfill";
import type { ScheduledPost } from "../api";
import type { PostGroup, SocialPostRow } from "./Queue";
import type { SocialSearch } from "./search";
import { formatSchedule, type SchedulingZone } from "./time";

export type QueueContext = {
	connections: readonly {
		id: string;
		name: string;
		platform: string;
		demo: boolean;
	}[];
	members: readonly { id: string; name: string }[];
};
export type PostGroupOptions = QueueContext & {
	zone: SchedulingZone;
	view: "queue" | "schedule";
	locale: string;
};

export function matchesPostSearch(
	post: ScheduledPost,
	search: SocialSearch,
	context: QueueContext,
): boolean {
	if (search.status && post.status !== search.status) return false;
	if (search.connectionId && post.connectionId !== search.connectionId)
		return false;
	const q = (search.q ?? "").trim().toLowerCase();
	if (!q) return true;
	const channel = context.connections.find(
		(item) => item.id === post.connectionId,
	);
	const author = context.members.find((item) => item.id === post.authorId);
	return [post.content, channel?.name, channel?.platform, author?.name]
		.filter(Boolean)
		.join(" ")
		.toLowerCase()
		.includes(q);
}

function buildRow(
	post: ScheduledPost,
	options: PostGroupOptions,
): SocialPostRow {
	const channel = options.connections.find(
		(item) => item.id === post.connectionId,
	);
	const author = options.members.find((item) => item.id === post.authorId);
	return {
		post,
		channelName: channel?.name || "Channel unavailable",
		platform: channel?.platform || "Platform unavailable",
		authorName: author?.name || "Writer unavailable",
		schedule: formatSchedule(post.scheduledAt, options.zone, options.locale),
		sample: channel?.demo === true,
	};
}

function scheduleInstant(post: ScheduledPost): Temporal.Instant | undefined {
	if (!post.scheduledAt) return undefined;
	try {
		return Temporal.Instant.from(post.scheduledAt);
	} catch {
		return undefined;
	}
}

function dayLabel(
	instant: Temporal.Instant,
	key: string,
	options: PostGroupOptions,
): string {
	try {
		return new Intl.DateTimeFormat(options.locale, {
			timeZone: options.zone.timeZone,
			dateStyle: "full",
		}).format(new Date(instant.epochMilliseconds));
	} catch {
		return key;
	}
}

/** Queue order is the RPC order; only schedule view sorts a separate derived array. */
export function postGroups(
	posts: readonly ScheduledPost[],
	options: PostGroupOptions,
): PostGroup[] {
	if (!posts.length) return [];
	if (options.view === "queue")
		return [
			{ key: "queue", rows: posts.map((post) => buildRow(post, options)) },
		];
	const dated = posts.map((post) => ({ post, instant: scheduleInstant(post) }));
	dated.sort((a, b) => {
		if (a.instant && b.instant) {
			const order = Temporal.Instant.compare(a.instant, b.instant);
			return (
				order || (a.post.id < b.post.id ? -1 : a.post.id > b.post.id ? 1 : 0)
			);
		}
		if (a.instant) return -1;
		if (b.instant) return 1;
		// Both trailing buckets preserve their incoming order.
		return Number(!!a.post.scheduledAt) - Number(!!b.post.scheduledAt);
	});
	const groups = new Map<string, PostGroup>();
	for (const { post, instant } of dated) {
		const key = instant
			? instant
					.toZonedDateTimeISO(options.zone.timeZone)
					.toPlainDate()
					.toString()
			: post.scheduledAt
				? "invalid-schedule"
				: "no-schedule";
		let group = groups.get(key);
		if (!group) {
			group = {
				key,
				label: instant
					? dayLabel(instant, key, options)
					: post.scheduledAt
						? "Scheduled time unavailable"
						: "No schedule",
				rows: [],
			};
			groups.set(key, group);
		}
		group.rows.push(buildRow(post, options));
	}
	return [...groups.values()];
}
