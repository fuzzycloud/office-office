import { useBlocker } from "@tanstack/react-router";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { Member, Project, Report, Task } from "../api";
import { getReport } from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { Button } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Notice } from "../ui/feedback";
import { safeReportUrl } from "./Body";
import {
	draftFromReport,
	newReportDraft,
	type ReportDraft,
	reportDraftFingerprint,
} from "./draft";
import ReportForm from "./Form";
import { type ReportField, textBytes, validateReportDraft } from "./validation";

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
	cause instanceof Error ? cause.message : "The request failed.";

/** The observed record initializes this editor once; only explicit reload discards it. */
export default function ReportEditor({
	initial,
	edition,
	currentUser,
	projects,
	tasks,
	canEdit,
	onSave,
	onSaved,
	onReload,
	onClose,
	onBusyChange,
}: {
	initial?: Report;
	edition?: Report;
	currentUser: Member;
	projects: Project[];
	tasks: Task[];
	canEdit: boolean;
	onSave: (draft: ReportDraft) => Promise<Report>;
	onSaved: (report: Report) => Promise<void>;
	onReload: (report: Report) => Promise<void>;
	onClose: () => void;
	onBusyChange: (busy: boolean) => void;
}) {
	const [baseline] = useState(() =>
		initial
			? draftFromReport(initial)
			: newReportDraft(currentUser.id, edition),
	);
	const [draft, setDraft] = useState(baseline);
	const [source, setSource] = useState({ title: "", url: "" });
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [invalidField, setInvalidField] = useState<ReportField>();
	const [confirmed, setConfirmed] = useState<Report>();
	const inFlight = useRef(false);
	const bypass = useRef(false);
	const alive = useRef(true);
	const titleId = useId();
	const confirmTitle = useId();
	const formId = useId();
	const dirty =
		reportDraftFingerprint(draft) !== reportDraftFingerprint(baseline) ||
		Boolean(source.title || source.url);
	const blocker = useBlocker({
		withResolver: true,
		enableBeforeUnload: () => !bypass.current && (dirty || busy),
		shouldBlockFn: ({ current, next }) =>
			!bypass.current &&
			(dirty || busy) &&
			contextKey(current.pathname, current.search) !==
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
	function clearValidation() {
		if (invalidField) {
			setInvalidField(undefined);
			setError("");
		}
	}
	function fail(field: ReportField, errorMessage: string) {
		setInvalidField(field);
		setError(errorMessage);
		requestAnimationFrame(() => {
			const control = (
				document.getElementById(formId) as HTMLFormElement | null
			)?.elements.namedItem(field);
			if (control instanceof HTMLElement) control.focus();
		});
	}
	function addSource() {
		if (busy || !canEdit || confirmed) return;
		if (!source.title.trim() || textBytes(source.title.trim()) > 200)
			return fail("sourceTitle", "Enter a source title of at most 200 bytes.");
		if (
			!safeReportUrl(source.url.trim()) ||
			textBytes(source.url.trim()) > 2048
		)
			return fail(
				"sourceUrl",
				"Enter an HTTP or HTTPS source URL without credentials, up to 2048 bytes.",
			);
		if (draft.sources.length >= 30)
			return fail("sources", "A report can have up to 30 sources.");
		setDraft((current) => ({
			...current,
			sources: [
				...current.sources,
				{ title: source.title.trim(), url: source.url.trim() },
			],
		}));
		setSource({ title: "", url: "" });
		clearValidation();
	}
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (inFlight.current || !canEdit || confirmed) return;
		if (source.title || source.url)
			return fail(
				source.title ? "sourceUrl" : "sourceTitle",
				"Add this source or clear both source fields before saving.",
			);
		const invalid = validateReportDraft(draft);
		if (invalid) return fail(invalid.field, invalid.message);
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		setError("");
		setInvalidField(undefined);
		let saved: Report | undefined;
		try {
			saved = await onSave(draft);
			requireCurrentSession(identity);
			if (!alive.current) return;
			setConfirmed(saved);
			allowNavigation();
			await onSaved(saved);
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(
					saved
						? `Report saved. Could not open the saved report: ${message(cause)}`
						: `${message(cause)} Your draft is still here.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	async function reload() {
		if (inFlight.current || !draft.id) return;
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		try {
			const latest = await getReport(draft.id);
			requireCurrentSession(identity);
			if (!alive.current) return;
			if (latest.id !== draft.id)
				throw new Error("The reload returned a different report.");
			allowNavigation();
			await onReload(latest);
		} catch (cause) {
			bypass.current = false;
			if (alive.current && identity === sessionIdentity())
				setError(`${message(cause)} Your draft is still here.`);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	return (
		<>
			<Dialog labelledBy={titleId} busy={busy} onClose={onClose}>
				<div className="modal-box max-w-4xl report-editor-dialog">
					<div className="flex items-center justify-between gap-4">
						<h2 id={titleId} className="text-xl font-semibold">
							{initial ? "Edit report" : edition ? "New edition" : "New report"}
						</h2>
						<Button
							className="btn-ghost btn-sm"
							disabled={busy}
							onClick={onClose}
						>
							Close
						</Button>
					</div>
					{initial && (
						<p className="text-sm text-base-content/65">
							Editing observed revision {baseline.revision}.
						</p>
					)}
					{!canEdit && (
						<Notice>
							Your role can no longer save reports. Your draft remains visible
							until you close it.
						</Notice>
					)}
					{error && (
						<Notice>
							<div>
								<p>{error}</p>
								{draft.id && !confirmed && (
									<Button
										className="btn-sm mt-2"
										disabled={busy}
										onClick={() => void reload()}
									>
										Reload report and discard draft
									</Button>
								)}
							</div>
						</Notice>
					)}
					{confirmed && (
						<Notice tone="success">
							<span>Report saved.</span>
							<Button
								className="btn-sm"
								disabled={busy}
								onClick={() =>
									void onSaved(confirmed).catch((cause: unknown) =>
										setError(
											`Report saved. Could not open it: ${message(cause)}`,
										),
									)
								}
							>
								Open saved report
							</Button>
						</Notice>
					)}
					<ReportForm
						id={formId}
						draft={draft}
						projects={projects}
						tasks={tasks}
						disabled={busy || !canEdit || Boolean(confirmed)}
						sourceTitle={source.title}
						sourceUrl={source.url}
						invalidField={invalidField}
						error={error}
						onChange={(changes) => {
							clearValidation();
							setDraft((current) => ({ ...current, ...changes }));
						}}
						onSourceChange={(changes) => {
							clearValidation();
							setSource((current) => ({ ...current, ...changes }));
						}}
						onAddSource={addSource}
						onRemoveSource={(index) => {
							clearValidation();
							setDraft((current) => ({
								...current,
								sources: current.sources.filter((_, item) => item !== index),
							}));
						}}
						onSubmit={submit}
					/>
					<div className="flex flex-wrap items-center justify-between gap-3 border-t border-base-300 pt-4">
						<span className="text-sm text-base-content/65">
							Author: {initial?.authorName || currentUser.name}
						</span>
						<Button
							type="submit"
							form={formId}
							className="btn-primary"
							busy={busy}
							disabled={!canEdit || Boolean(confirmed)}
						>
							Save report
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
							Unsaved report changes
						</h2>
						<p className="my-4">
							{busy
								? "Wait for the current request to finish. Your draft stays here."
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
