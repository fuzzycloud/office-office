import { useBlocker } from "@tanstack/react-router";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { getWorkspace, type ScheduledPost, type Workspace } from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { Button } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Notice } from "../ui/feedback";
import PostForm, { type PostField } from "./Form";
import {
	createScheduleDraft,
	resolveSchedule,
	type ScheduleDraft,
} from "./time";

function plain(post: ScheduledPost): ScheduledPost {
	return {
		id: post.id,
		connectionId: post.connectionId,
		content: post.content,
		scheduledAt: post.scheduledAt,
		status: post.status,
		authorId: post.authorId,
		revision: post.revision,
	};
}
type FormState = { draft: ScheduledPost; schedule: ScheduleDraft };
type Attempt = { post: ScheduledPost; fingerprint: string; actorId: string };
function fingerprint({ draft, schedule }: FormState) {
	const result = resolveSchedule(schedule);
	return JSON.stringify([
		draft.connectionId,
		draft.content,
		draft.status,
		result.ok
			? ["instant", result.instant]
			: [
					"unresolved",
					schedule.local,
					schedule.occurrence,
					schedule.originalInstant,
				],
		schedule.zone.timeZone,
	]);
}
function contextKey(pathname: string, search: unknown) {
	const value = search as Record<string, unknown>;
	return JSON.stringify([
		pathname,
		value.sourceKind,
		value.sourceId,
		value.revision,
		value.create,
		value.edit,
	]);
}
const message = (cause: unknown) =>
	cause instanceof Error ? cause.message : "The post request failed.";

/** Owns one draft and its immutable retry attempt; workspace refreshes never rebase either. */
export default function PostEditor({
	initial,
	connectionId,
	workspace,
	canEdit,
	readError,
	onSave,
	onSaved,
	onReload,
	onClose,
	onBusyChange,
	onRefresh,
}: {
	initial?: ScheduledPost;
	connectionId?: string;
	workspace: Workspace;
	canEdit: boolean;
	readError?: string;
	onSave: (draft: ScheduledPost) => Promise<ScheduledPost>;
	onSaved: (post: ScheduledPost) => Promise<void>;
	onReload: (post: ScheduledPost) => Promise<void>;
	onClose: () => void;
	onBusyChange: (busy: boolean) => void;
	onRefresh: () => Promise<void>;
}) {
	const [baseline, setBaseline] = useState<FormState>(() => {
		const draft = initial
			? plain(initial)
			: {
					id: crypto.randomUUID(),
					connectionId: connectionId ?? workspace.connections[0]?.id ?? "",
					content: "",
					scheduledAt: "",
					status: "draft",
					authorId: workspace.currentUser.id,
					revision: 0,
				};
		return {
			draft,
			schedule: createScheduleDraft(
				draft.scheduledAt,
				workspace.settings.timezone,
			),
		};
	});
	const [form, setForm] = useState(baseline);
	const current = useRef(form);
	current.current = form;
	const [attempt, setAttempt] = useState<Attempt>();
	const attemptRef = useRef<Attempt | undefined>(undefined);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [invalidField, setInvalidField] = useState<PostField>();
	const [confirmed, setConfirmed] = useState<ScheduledPost>();
	const inFlight = useRef(false),
		alive = useRef(true),
		bypass = useRef(false);
	const titleId = useId(),
		confirmTitle = useId(),
		formId = useId();
	const dirty = fingerprint(form) !== fingerprint(baseline) || Boolean(attempt);
	const writable = canEdit && !readError;
	const blocker = useBlocker({
		withResolver: true,
		enableBeforeUnload: () => !bypass.current && (dirty || inFlight.current),
		shouldBlockFn: ({ current: from, next }) =>
			!bypass.current &&
			(dirty || inFlight.current) &&
			contextKey(from.pathname, from.search) !==
				contextKey(next.pathname, next.search),
	});
	const currentBlocker = useRef(blocker);
	currentBlocker.current = blocker;
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	useEffect(() => {
		onBusyChange(busy);
		return () => onBusyChange(false);
	}, [busy, onBusyChange]);
	function allowNavigation() {
		bypass.current = true;
		if (currentBlocker.current.status === "blocked")
			currentBlocker.current.reset();
	}
	function recordAttempt(value?: Attempt) {
		attemptRef.current = value;
		setAttempt(value);
	}
	function update(value: Partial<FormState>) {
		const next = { ...current.current, ...value };
		current.current = next;
		setForm(next);
		setInvalidField(undefined);
		setError("");
		setNotice("");
	}
	function fail(field: PostField, text: string) {
		setInvalidField(field);
		setError(text);
		requestAnimationFrame(() => {
			const control = (
				document.getElementById(formId) as HTMLFormElement | null
			)?.elements.namedItem(field);
			if (control instanceof HTMLElement) control.focus();
		});
	}
	function prepare(): Attempt | undefined {
		const { draft, schedule } = current.current;
		if (
			!workspace.connections.some(
				(channel) => channel.id === draft.connectionId,
			)
		)
			return void fail("connectionId", "Choose an available channel.");
		if (
			!draft.content.trim() ||
			new TextEncoder().encode(draft.content).length > 3000
		)
			return void fail(
				"content",
				"Post content is required and must be 3000 UTF-8 bytes or fewer.",
			);
		if (!["draft", "queued", "needs_review"].includes(draft.status))
			return void fail("status", "Choose a valid post status.");
		const result = resolveSchedule(schedule);
		if (!result.ok) return void fail("scheduledAt", result.message);
		if (draft.status === "queued" && !result.instant)
			return void fail("scheduledAt", "Queued posts need a scheduled time.");
		return {
			post: { ...plain(draft), scheduledAt: result.instant },
			fingerprint: fingerprint(current.current),
			actorId: workspace.currentUser.id,
		};
	}
	async function save() {
		if (inFlight.current || !writable || confirmed) return;
		const submitted = attemptRef.current ?? prepare();
		if (!submitted) return;
		recordAttempt(submitted);
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		setError("");
		setNotice("");
		setInvalidField(undefined);
		let receipt: ScheduledPost | undefined;
		try {
			const result = await onSave(plain(submitted.post));
			requireCurrentSession(identity);
			if (!alive.current || attemptRef.current !== submitted) return;
			if (
				result.id !== submitted.post.id ||
				result.revision !== submitted.post.revision + 1 ||
				result.authorId !== submitted.actorId ||
				result.connectionId !== submitted.post.connectionId ||
				result.content !== submitted.post.content ||
				result.status !== submitted.post.status ||
				result.scheduledAt !== submitted.post.scheduledAt
			)
				throw new Error(
					"The save response does not confirm the original post intent.",
				);
			receipt = plain(result);
			const newer = fingerprint(current.current) !== submitted.fingerprint;
			const zone = current.current.schedule.zone;
			const saved: FormState = {
				draft: receipt,
				schedule: {
					...createScheduleDraft(receipt.scheduledAt, zone.requested),
					zone,
				},
			};
			setBaseline(saved);
			recordAttempt(undefined);
			if (newer) {
				const next = {
					...current.current,
					draft: {
						...current.current.draft,
						id: receipt.id,
						revision: receipt.revision,
						authorId: receipt.authorId,
					},
				};
				current.current = next;
				setForm(next);
				setNotice(
					"Original save confirmed. Your newer edits remain unsaved; Save changes updates this same post.",
				);
			} else {
				current.current = saved;
				setForm(saved);
				setConfirmed(receipt);
				allowNavigation();
				await onSaved(receipt);
				requireCurrentSession(identity);
			}
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(
					receipt
						? `Post saved. Could not open the saved post: ${message(cause)}`
						: `${message(cause)} Your draft is kept. Retry original save sends the same original intent.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	async function reload() {
		if (inFlight.current) return;
		const identity = sessionIdentity(),
			id = current.current.draft.id;
		inFlight.current = true;
		setBusy(true);
		try {
			const latest = await getWorkspace();
			requireCurrentSession(identity);
			if (!alive.current) return;
			if (latest.currentUser.id !== workspace.currentUser.id)
				throw new Error("Your session changed while reloading the post.");
			const post = latest.posts.find((item) => item.id === id);
			if (!post)
				throw new Error(
					"This post could not be found. No other post was selected.",
				);
			allowNavigation();
			await onReload(plain(post));
			requireCurrentSession(identity);
		} catch (cause) {
			bypass.current = false;
			if (alive.current && identity === sessionIdentity())
				setError(`${message(cause)} Your draft is kept.`);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	async function openSaved() {
		if (!confirmed || inFlight.current) return;
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		try {
			await onSaved(plain(confirmed));
			requireCurrentSession(identity);
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(`Post saved. Could not open it: ${message(cause)}`);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	function close() {
		if (!inFlight.current) onClose();
	}
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		void save();
	}
	return (
		<>
			<Dialog labelledBy={titleId} busy={busy} onClose={close}>
				<div className="modal-box max-h-[90dvh] max-w-2xl overflow-hidden flex flex-col gap-4">
					<header className="flex items-start justify-between gap-4 shrink-0">
						<div>
							<h2 id={titleId} className="text-xl font-semibold">
								{initial ? "Edit post" : "Add post"}
							</h2>
							<p className="text-sm text-base-content/65">
								{form.draft.revision
									? `Observed revision ${form.draft.revision}. `
									: ""}
								Queue planning only. This will not publish to a channel.
							</p>
						</div>
						<Button
							className="btn-ghost btn-sm"
							disabled={busy}
							onClick={close}
						>
							Close
						</Button>
					</header>
					{!canEdit && (
						<Notice>
							Your role can no longer save posts. Your draft remains visible
							until you close it.
						</Notice>
					)}
					{readError && (
						<Notice>
							{readError} Your draft is kept. Refresh the workspace before
							saving.
							<Button
								className="btn-sm"
								disabled={busy}
								onClick={() => void onRefresh()}
							>
								Refresh workspace
							</Button>
						</Notice>
					)}
					{workspace.settings.timezone !== form.schedule.zone.requested && (
						<Notice tone="info">
							The workspace timezone changed. This draft keeps{" "}
							{form.schedule.zone.timeZone} until you reload or open another
							editor.
						</Notice>
					)}
					{error && <Notice>{error}</Notice>}
					{notice && <Notice tone="success">{notice}</Notice>}
					<PostForm
						id={formId}
						draft={form.draft}
						schedule={form.schedule}
						workspace={workspace}
						disabled={busy || !writable || Boolean(confirmed)}
						invalidField={invalidField}
						error={error}
						onChange={(changes) =>
							update({ draft: { ...current.current.draft, ...changes } })
						}
						onScheduleChange={(changes) =>
							update({ schedule: { ...current.current.schedule, ...changes } })
						}
						onSubmit={submit}
					/>
					<div className="flex flex-wrap gap-2 shrink-0 border-t border-base-300 pt-4">
						{attempt && (
							<Button
								className="btn-outline"
								disabled={busy || !writable}
								onClick={() => void save()}
							>
								Retry original save
							</Button>
						)}
						{error && !confirmed && (
							<Button
								className="btn-ghost"
								disabled={busy}
								onClick={() => void reload()}
							>
								Reload post and discard draft
							</Button>
						)}
						{confirmed && (
							<Button
								className="btn-outline"
								disabled={busy}
								onClick={() => void openSaved()}
							>
								Open saved post
							</Button>
						)}
						<Button
							type="submit"
							form={formId}
							className="btn-primary ml-auto"
							busy={busy}
							disabled={!writable || Boolean(confirmed)}
						>
							{form.draft.revision ? "Save changes" : "Add post"}
						</Button>
					</div>
				</div>
			</Dialog>
			{blocker.status === "blocked" && (
				<Dialog
					labelledBy={confirmTitle}
					busy={busy}
					onClose={() => blocker.reset()}
				>
					<div className="modal-box max-w-md">
						<h2 id={confirmTitle} className="text-xl font-semibold">
							Unsaved post changes
						</h2>
						<p className="my-4">
							{busy
								? "Wait for the current request to finish. Your draft stays here."
								: attempt
									? "A save may already have reached the office. Leaving discards this local draft and its original retry intent."
									: "Leaving this editor discards its unsaved changes."}
						</p>
						<div className="flex flex-wrap justify-end gap-2">
							<Button disabled={busy} onClick={() => blocker.reset()}>
								Keep editing
							</Button>
							<Button
								className="btn-error"
								disabled={busy}
								onClick={() => blocker.proceed()}
							>
								Discard changes
							</Button>
						</div>
					</div>
				</Dialog>
			)}
		</>
	);
}
