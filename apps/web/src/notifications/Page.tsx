import { Code, ConnectError } from "@connectrpc/connect";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import ActivityHistory from "../ActivityHistory";
import { getNotification, listNotifications, type Workspace } from "../api";
import { ContextPanel } from "../ui/ContextPanel";
import { Button, Field } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Empty, Loading, Notice } from "../ui/feedback";
import { TabPanel, Tabs } from "../ui/Tabs";
import { NotificationComposer } from "./Composer";
import { NotificationDetails } from "./Details";
import { label, statuses, time } from "./format";
import type { AttentionSearch } from "./search";
import "./notifications.css";

export default function NotificationsPage({
	workspace,
}: {
	workspace: Workspace;
}) {
	const search = useSearch({ from: "/notifications" });
	const navigate = useNavigate({ from: "/notifications" });
	const scope = search.scope ?? "inbox",
		status = search.status ?? "",
		offset = search.offset ?? 0;
	const selectedId =
		search.notificationId ??
		(search.sourceKind === "notification" ? search.sourceId : undefined);
	const [detailBusy, setDetailBusy] = useState(false);
	const [composerBusy, setComposerBusy] = useState(false);
	const opener = useRef<HTMLElement | null>(null);
	const composeTitle = useId();
	const admin = workspace.currentUser.role === "admin";
	const canCompose = workspace.currentUser.role !== "viewer";
	const scopeAllowed = scope !== "all" || admin;
	const patch = (value: Partial<AttentionSearch>, replace = false) =>
		navigate({
			search: (old) => ({ ...old, ...value }),
			replace,
			resetScroll: false,
		});
	const query = useQuery({
		queryKey: [
			"notifications",
			"list",
			workspace.currentUser.id,
			scope,
			status,
			offset,
		],
		queryFn: () => listNotifications({ scope, status, pageSize: 20, offset }),
		enabled: scope !== "activity" && scopeAllowed,
		retry: false,
		refetchInterval: 20000,
		refetchIntervalInBackground: false,
	});
	const selected = useQuery({
		queryKey: ["notifications", "detail", workspace.currentUser.id, selectedId],
		queryFn: () => getNotification(selectedId ?? ""),
		enabled: !!selectedId,
		retry: false,
		refetchOnWindowFocus: false,
	});
	const cachedAccess =
		!selected.data ||
		admin ||
		selected.data.senderId === workspace.currentUser.id ||
		selected.data.recipientId === workspace.currentUser.id;
	const unavailable =
		!cachedAccess ||
		(selected.isError &&
			(!selected.data ||
				(selected.error instanceof ConnectError &&
					[Code.NotFound, Code.PermissionDenied, Code.Unauthenticated].includes(
						selected.error.code,
					))));
	const notification = selectedId && !unavailable ? selected.data : undefined;
	async function closeSelection() {
		if (detailBusy) return;
		const id = selectedId;
		await patch({
			notificationId: undefined,
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
		});
		requestAnimationFrame(() => {
			const row = Array.from(
				document.querySelectorAll<HTMLButtonElement>(
					"button[data-notification-id]",
				),
			).find((node) => node.dataset.notificationId === id);
			(opener.current?.isConnected ? opener.current : row)?.focus();
		});
	}
	const changeView = (value: Partial<AttentionSearch>) => {
		if (detailBusy) return;
		void patch({
			...value,
			notificationId: undefined,
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
		});
	};
	const tabs = [
		{ value: "inbox", label: "My inbox" },
		{ value: "sent", label: "Sent" },
		...(admin ? [{ value: "all", label: "All" }] : []),
		{ value: "activity", label: "Office activity" },
	];
	return (
		<div
			className={`attention-workspace ${notification ? "has-notification-detail" : ""}`}
		>
			<section className="attention-main" aria-label="Notifications">
				<p className="attention-intro">
					Requests and updates for your office. Reading and acknowledging are
					separate actions.
				</p>
				<Tabs
					id="notification-views"
					label="Notification scope"
					value={scopeAllowed ? scope : "inbox"}
					onValueChange={(value) =>
						changeView({ scope: value as AttentionSearch["scope"], offset: 0 })
					}
					items={tabs.map((tab) => ({ ...tab, disabled: detailBusy }))}
				/>
				{!scopeAllowed ? (
					<Notice>
						Only administrators can view all notifications.{" "}
						<Button
							className="btn-sm"
							onClick={() => changeView({ scope: "inbox", offset: 0 })}
						>
							Return to my inbox
						</Button>
					</Notice>
				) : (
					<TabPanel id="notification-views" value={scope}>
						{scope === "activity" ? (
							<ActivityHistory
								workspace={workspace}
								offset={search.activityOffset ?? 0}
								onOffsetChange={(value) =>
									void patch({ activityOffset: value })
								}
							/>
						) : (
							<>
								<div className="attention-toolbar">
									<Field label="Status">
										{(control) => (
											<select
												{...control}
												className="select select-bordered select-sm"
												value={status}
												disabled={detailBusy}
												onChange={(event) =>
													changeView({
														status:
															(event.target
																.value as AttentionSearch["status"]) ||
															undefined,
														offset: 0,
													})
												}
											>
												<option value="">All statuses</option>
												{statuses.map((value) => (
													<option key={value} value={value}>
														{label(value)}
													</option>
												))}
											</select>
										)}
									</Field>
									<Button
										className="btn-ghost btn-sm"
										aria-label="Refresh notifications"
										busy={query.isFetching || selected.isFetching}
										onClick={() => {
											void query.refetch();
											if (selectedId) void selected.refetch();
										}}
									>
										Refresh
									</Button>
								</div>
								{query.isPending && <Loading label="Loading notifications" />}
								{query.isError && (
									<Notice>
										Could not load notifications: {query.error.message}{" "}
										<Button
											className="btn-sm"
											onClick={() => void query.refetch()}
										>
											Retry notifications
										</Button>
									</Notice>
								)}
								{query.data && (
									<>
										<ul
											className="notification-list"
											aria-label="Notification items"
										>
											{query.data.notifications.map((item) => (
												<li
													key={item.id}
													className={
														selectedId === item.id ? "is-selected" : ""
													}
												>
													<button
														type="button"
														data-notification-id={item.id}
														aria-label={`Open notification: ${item.title}`}
														aria-describedby={`notification-meta-${item.id} notification-status-${item.id}`}
														aria-current={
															selectedId === item.id ? "true" : undefined
														}
														className="notification-row"
														disabled={detailBusy}
														onClick={() => {
															opener.current =
																document.activeElement instanceof HTMLElement
																	? document.activeElement
																	: null;
															void patch({
																notificationId: item.id,
																sourceKind: undefined,
																sourceId: undefined,
																revision: undefined,
															});
														}}
													>
														<span className="notification-row-title">
															{item.readAt === 0n && (
																<span
																	className="notification-unread"
																	aria-hidden="true"
																/>
															)}
															<strong>{item.title}</strong>
														</span>
														<span
															id={`notification-meta-${item.id}`}
															className="notification-row-meta"
														>
															{workspace.members.find(
																(member) =>
																	member.id ===
																	(scope === "sent"
																		? item.recipientId
																		: item.senderId),
															)?.name ?? "Former teammate"}{" "}
															· {label(item.kind)} · {time(item.createdAt)}
														</span>
														<span
															id={`notification-status-${item.id}`}
															className="notification-row-status"
														>
															<span>{label(item.status)}</span>
															<span>
																{item.readAt === 0n ? "Unread" : "Read"}
															</span>
														</span>
													</button>
												</li>
											))}
										</ul>
										{!query.data.notifications.length && (
											<Empty
												title="No notifications match this view"
												body="Choose another status or scope to see more requests and updates."
											/>
										)}
										<nav
											className="attention-pagination"
											aria-label="Notification pages"
										>
											<p>
												{query.data.notifications.length
													? `${offset + 1}–${offset + query.data.notifications.length} of ${query.data.totalCount}`
													: `0 on this page · ${query.data.totalCount} total`}
											</p>
											<div>
												{offset > 0 && !query.data.notifications.length && (
													<Button
														className="btn-sm"
														disabled={detailBusy || query.isFetching}
														onClick={() => changeView({ offset: 0 })}
													>
														First notification page
													</Button>
												)}
												<Button
													className="btn-sm"
													disabled={detailBusy || !offset || query.isFetching}
													onClick={() =>
														changeView({ offset: Math.max(0, offset - 20) })
													}
												>
													Previous
												</Button>
												<Button
													className="btn-sm"
													disabled={
														detailBusy ||
														!query.data.nextOffset ||
														query.isFetching
													}
													onClick={() =>
														changeView({ offset: query.data.nextOffset })
													}
												>
													Next
												</Button>
											</div>
										</nav>
									</>
								)}
							</>
						)}
					</TabPanel>
				)}
				{selectedId && selected.isPending && (
					<Loading label="Opening notification" />
				)}
				{unavailable && (
					<Notice>
						<span>
							Notification unavailable. It may be missing or outside your
							access.
						</span>
						<Button className="btn-sm" onClick={() => void closeSelection()}>
							Clear notification link
						</Button>
					</Notice>
				)}
				{selected.isError && notification && (
					<Notice>
						Could not refresh this notification. Your viewed record and draft
						are kept.{" "}
						<Button className="btn-sm" onClick={() => void selected.refetch()}>
							Retry notification
						</Button>
					</Notice>
				)}
				{search.compose && !canCompose && (
					<Notice>
						Your role cannot send notifications.{" "}
						<Button
							className="btn-sm"
							onClick={() => void patch({ compose: undefined }, true)}
						>
							Close notification composer
						</Button>
					</Notice>
				)}
			</section>
			{notification && (
				<ContextPanel
					key={notification.id}
					label={notification.title}
					busy={detailBusy}
					deferMode={!!search.compose}
					onClose={() => void closeSelection()}
				>
					<NotificationDetails
						notification={notification}
						workspace={workspace}
						onClose={() => void closeSelection()}
						onBusyChange={setDetailBusy}
					/>
				</ContextPanel>
			)}
			{search.compose && canCompose && (
				<Dialog
					labelledBy={composeTitle}
					busy={composerBusy}
					onClose={() => void patch({ compose: undefined }, true)}
					className="notification-compose-dialog"
				>
					<div className="modal-box max-w-2xl p-0">
						<NotificationComposer
							headingId={composeTitle}
							members={workspace.members}
							projects={workspace.projects}
							tasks={workspace.tasks}
							onClose={() => void patch({ compose: undefined }, true)}
							onBusyChange={setComposerBusy}
						/>
					</div>
				</Dialog>
			)}
		</div>
	);
}
