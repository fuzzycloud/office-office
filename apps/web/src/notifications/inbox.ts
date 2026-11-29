import { useQuery } from "@tanstack/react-query";
import { listNotifications, type Notification } from "../api";

export const needsAttention = (notification: Notification) =>
	notification.kind !== "notice" &&
	["pending", "claimed"].includes(notification.status);
export const isUnread = (notification: Notification) =>
	notification.readAt === 0n;

/** Offset pages may overlap during concurrent writes; retain each ID's newest observed version. */
export async function loadInbox(): Promise<Notification[]> {
	const records = new Map<string, Notification>();
	let offset = 0;
	for (;;) {
		const page = await listNotifications({
			scope: "inbox",
			status: "",
			pageSize: 100,
			offset,
		});
		for (const notification of page.notifications) {
			const previous = records.get(notification.id);
			if (!previous || notification.revision > previous.revision)
				records.set(notification.id, notification);
		}
		if (!page.nextOffset) return [...records.values()];
		if (page.nextOffset <= offset)
			throw new Error(
				"The inbox page did not advance. Refresh to load the complete inbox.",
			);
		offset = page.nextOffset;
	}
}

export function useInbox(memberId: string) {
	return useQuery({
		queryKey: ["notifications", "inbox-summary", memberId],
		queryFn: loadInbox,
		enabled: !!memberId,
		refetchInterval: 20_000,
		retry: false,
	});
}
