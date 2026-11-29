import { Code, ConnectError } from "@connectrpc/connect";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import ActionIcon from "../ActionIcon";
import {
	getNotification,
	type Notification,
	updateNotification,
	type Workspace,
} from "../api";
import SourceLink from "../SourceLink";
import { Button, Field } from "../ui/controls";
import { Notice } from "../ui/feedback";
import { label, time } from "./format";

/** Read receipts may advance metadata; changed action fields require a fresh review. */
function actionIntent(record: Notification) {
	return JSON.stringify([
		record.id,
		record.kind,
		record.status,
		record.claimId,
		record.note,
		record.resultKind,
		record.resultId,
		record.resultRevision,
		record.sourceKind,
		record.sourceId,
		record.sourceRevision,
		record.senderId,
		record.recipientId,
		record.title,
		record.body,
	]);
}
const changedMessage =
	"This notification changed while you were responding. Your note is kept. Reload latest notification to review it before acting.";
type Action = "read" | "acknowledge" | "dismiss" | "cancel";

export function NotificationDetails({
	notification,
	workspace,
	onClose,
	onBusyChange,
}: {
	notification: Notification;
	workspace: Workspace;
	onClose: () => void;
	onBusyChange?: (busy: boolean) => void;
}) {
	const cache = useQueryClient();
	const [observed, setObserved] = useState(notification);
	const [external, setExternal] = useState<Notification | null>(null);
	const [note, setNote] = useState("");
	const [confirmCancel, setConfirmCancel] = useState(false);
	const [error, setError] = useState("");
	const [conflict, setConflict] = useState(false);
	const [reloading, setReloading] = useState(false);
	const inFlight = useRef(false);
	const record = external ?? observed;
	const mine = record.recipientId === workspace.currentUser.id;
	const terminal = ["acknowledged", "dismissed", "cancelled"].includes(
		record.status,
	);
	const reviewRequest = record.sourceKind === "report_review";
	const canCancel =
		!reviewRequest &&
		!terminal &&
		(record.senderId === workspace.currentUser.id ||
			workspace.currentUser.role === "admin");
	const memberName = (id: string) =>
		workspace.members.find((member) => member.id === id)?.name ??
		"Former teammate";
	useEffect(() => {
		if (
			notification.id === observed.id &&
			notification.revision > observed.revision
		) {
			setExternal(notification);
			setConflict(true);
			setError(changedMessage);
			setConfirmCancel(false);
		}
	}, [notification, observed.id, observed.revision]);
	const mutation = useMutation({
		mutationFn: ({
			action,
			base,
			note: submittedNote,
		}: {
			action: Action;
			base: Notification;
			note: string;
		}) =>
			updateNotification({
				id: base.id,
				expectedRevision: base.revision,
				action,
				claimId: action === "read" ? "" : base.claimId,
				note: submittedNote,
			}),
		onSuccess: async (response, submitted) => {
			const receipt = response.notification;
			setConfirmCancel(false);
			if (
				submitted.action === "read" &&
				actionIntent(receipt) !== actionIntent(submitted.base)
			) {
				setExternal(receipt);
				setConflict(true);
				setError(changedMessage);
			} else {
				setObserved(receipt);
				setExternal(null);
				setConflict(false);
				setError("");
				if (submitted.action !== "read") setNote("");
			}
			await Promise.all([
				cache.invalidateQueries({ queryKey: ["notifications"] }),
				cache.invalidateQueries({ queryKey: ["activity"] }),
			]);
		},
		onError: (cause) => {
			const stale =
				cause instanceof ConnectError &&
				(cause.code === Code.Aborted || cause.code === Code.FailedPrecondition);
			setConflict(stale);
			setError(
				stale
					? changedMessage
					: `${cause instanceof Error ? cause.message : "Could not update this notification."} Your note is kept.`,
			);
		},
		onSettled: () => {
			inFlight.current = false;
		},
	});
	const busy = mutation.isPending || reloading;
	useEffect(() => {
		onBusyChange?.(busy);
	}, [busy, onBusyChange]);
	useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
	function submit(action: Action) {
		if (inFlight.current || busy || conflict) return;
		inFlight.current = true;
		setError("");
		mutation.mutate({
			action,
			base: observed,
			note: action === "read" ? "" : note.trim(),
		});
	}
	async function reload() {
		if (inFlight.current) return;
		inFlight.current = true;
		setReloading(true);
		try {
			const latest = await getNotification(observed.id);
			setObserved(latest);
			setExternal(null);
			setConflict(false);
			setError("");
			setConfirmCancel(false);
			await cache.invalidateQueries({ queryKey: ["notifications"] });
		} catch (cause) {
			setError(
				`${cause instanceof Error ? cause.message : "Could not reload this notification."} Your note is kept.`,
			);
		} finally {
			inFlight.current = false;
			setReloading(false);
		}
	}
	const sourceRoute = !!(record.sourceKind && record.sourceId);
	const sourceTitle =
		workspace.tasks.find(
			(task) => record.sourceKind === "task" && task.id === record.sourceId,
		)?.title ??
		workspace.projects.find(
			(project) =>
				record.sourceKind === "project" && project.id === record.sourceId,
		)?.name;
	return (
		<article
			id={`source-notification-${record.id}`}
			aria-label={record.title}
			className="notification-detail"
		>
			<header className="notification-detail-header">
				<h2>{record.title}</h2>
				<Button
					className="btn-ghost btn-square btn-sm"
					aria-label="Close notification details"
					onClick={onClose}
					disabled={busy}
				>
					<ActionIcon name="close" />
				</Button>
			</header>
			<div className="notification-status">
				<span className="badge badge-outline">{label(record.kind)}</span>
				<span
					className={`badge ${["pending", "claimed"].includes(record.status) ? "badge-warning" : "badge-ghost"}`}
				>
					{label(record.status)}
				</span>
				<span>
					{record.readAt > 0n ? `Read ${time(record.readAt)}` : "Unread"}
				</span>
			</div>
			<p className="notification-body">{record.body}</p>
			<dl className="notification-metadata">
				<div>
					<dt>From</dt>
					<dd>{memberName(record.senderId)}</dd>
				</div>
				<div>
					<dt>To</dt>
					<dd>{memberName(record.recipientId)}</dd>
				</div>
				<div>
					<dt>Sent</dt>
					<dd>{time(record.createdAt)}</dd>
				</div>
				{record.revision > 1 && (
					<div>
						<dt>Updated</dt>
						<dd>
							{time(record.updatedAt)} · {memberName(record.updatedBy)}
						</dd>
					</div>
				)}
			</dl>
			{sourceRoute && (
				<p className="notification-source">
					<SourceLink
						kind={record.sourceKind}
						id={record.sourceId}
						revision={record.sourceRevision}
					>
						Open related {label(record.sourceKind)}
					</SourceLink>
					{sourceTitle && <span> — {sourceTitle}</span>}
				</p>
			)}
			{record.resultId && (
				<p>
					<SourceLink
						kind={record.resultKind}
						id={record.resultId}
						revision={record.resultRevision}
					>
						Open result {record.resultKind}
						{record.resultRevision ? ` revision ${record.resultRevision}` : ""}
					</SourceLink>
				</p>
			)}
			{record.note && <p className="notification-body">Note: {record.note}</p>}
			{record.status === "claimed" && (
				<p className="notification-context">
					A teammate or connected service has claimed this request. A claim does
					not confirm that work is running.
				</p>
			)}
			{record.status === "acknowledged" && (
				<p className="notification-context">
					This notification was handled. Task completion and approval are
					separate.
				</p>
			)}
			{reviewRequest && !terminal && (
				<p className="notification-context">
					<SourceLink
						kind={record.sourceKind}
						id={record.sourceId}
						revision={record.sourceRevision}
					>
						Review this report or cancel its review request
					</SourceLink>
					. Review decisions are recorded on the report.
				</p>
			)}
			{error && <Notice>{error}</Notice>}
			{conflict && (
				<Button
					className="btn-outline btn-sm"
					busy={reloading}
					disabled={mutation.isPending}
					onClick={() => void reload()}
				>
					Reload latest notification
				</Button>
			)}
			{(mine || canCancel || note) && (
				<fieldset disabled={busy} className="notification-response">
					{((!terminal && !reviewRequest) || note) && (
						<Field
							label="Response note (optional)"
							hint={
								terminal && note
									? "Your unsent note is kept here for copying; it has not been submitted."
									: undefined
							}
						>
							{(control) => (
								<input
									{...control}
									className="input input-bordered input-sm w-full"
									value={note}
									onChange={(event) => setNote(event.target.value)}
									maxLength={2000}
									readOnly={terminal || reviewRequest}
								/>
							)}
						</Field>
					)}
					<div className="notification-actions">
						{mine && record.readAt === 0n && (
							<Button
								className="btn-ghost btn-sm"
								disabled={conflict}
								onClick={() => submit("read")}
							>
								Mark read
							</Button>
						)}
						{mine && !terminal && !reviewRequest && (
							<>
								<Button
									className="btn-primary btn-sm"
									disabled={conflict}
									onClick={() => submit("acknowledge")}
								>
									Acknowledge
								</Button>
								<Button
									className="btn-ghost btn-sm"
									disabled={conflict}
									onClick={() => submit("dismiss")}
								>
									Dismiss
								</Button>
							</>
						)}
						{canCancel &&
							(confirmCancel ? (
								<>
									<span>Cancel this notification?</span>
									<Button
										className="btn-error btn-sm"
										disabled={conflict}
										onClick={() => submit("cancel")}
									>
										Confirm cancellation
									</Button>
									<Button
										className="btn-ghost btn-sm"
										onClick={() => setConfirmCancel(false)}
									>
										Keep notification
									</Button>
								</>
							) : (
								<Button
									className="btn-ghost btn-sm"
									disabled={conflict}
									onClick={() => setConfirmCancel(true)}
								>
									Cancel notification
								</Button>
							))}
					</div>
				</fieldset>
			)}
		</article>
	);
}
