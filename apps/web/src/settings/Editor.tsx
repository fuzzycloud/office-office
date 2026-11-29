import { useBlocker } from "@tanstack/react-router";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { SettingsInput, Workspace } from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { Button, Field } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Notice } from "../ui/feedback";
import { themes } from "./themes";

type Settings = Workspace["settings"];
type Draft = Pick<Settings, "workspaceName" | "timezone" | "defaultTheme">;
type SettingsField = keyof Draft;
const plain = ({
	workspaceName,
	timezone,
	defaultTheme,
}: Settings | Draft): Draft => ({ workspaceName, timezone, defaultTheme });
const fingerprint = (settings: Draft) =>
	JSON.stringify([
		settings.workspaceName,
		settings.timezone,
		settings.defaultTheme,
	]);
const bytes = (value: string) => new TextEncoder().encode(value).length;
function supportedZone(zone: string) {
	try {
		new Intl.DateTimeFormat("en", { timeZone: zone });
		return true;
	} catch {
		return false;
	}
}
const message = (cause: unknown) =>
	cause instanceof Error ? cause.message : "The request failed.";

/** Shared settings are unversioned: retain local intent and make refreshed changes explicit. */
export default function SettingsEditor({
	settings,
	canManage,
	readError,
	onSave,
	onRefresh,
}: {
	settings: Settings;
	canManage: boolean;
	readError?: string;
	onSave: (settings: SettingsInput) => Promise<Settings>;
	onRefresh: () => Promise<void>;
}) {
	const [baseline, setBaseline] = useState(() => plain(settings));
	const [draft, setDraft] = useState(() => plain(settings));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [saved, setSaved] = useState(false);
	const [invalidField, setInvalidField] = useState<SettingsField>();
	const inFlight = useRef(false),
		alive = useRef(true);
	const current = useRef(draft),
		currentBaseline = useRef(baseline);
	current.current = draft;
	currentBaseline.current = baseline;
	const incoming = useRef(plain(settings));
	incoming.current = plain(settings);
	const incomingKey = fingerprint(settings);
	const observedIncoming = useRef(incomingKey);
	const dirty = fingerprint(draft) !== fingerprint(baseline);
	const changed = incomingKey !== fingerprint(baseline);
	const canWrite = canManage && !readError;
	const formId = useId(),
		discardTitle = useId();
	const blocker = useBlocker({
		withResolver: true,
		enableBeforeUnload: () => dirty || inFlight.current,
		shouldBlockFn: ({ current: from, next }) =>
			(dirty || inFlight.current) && from.pathname !== next.pathname,
	});
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	useEffect(() => {
		// Consume actual prop changes, never re-adopt unchanged pre-save props over
		// a newly confirmed receipt. Defer a read arriving during a write until done.
		if (busy || inFlight.current || observedIncoming.current === incomingKey)
			return;
		observedIncoming.current = incomingKey;
		if (
			fingerprint(current.current) === fingerprint(currentBaseline.current) &&
			incomingKey !== fingerprint(currentBaseline.current)
		) {
			const next = plain(incoming.current);
			current.current = next;
			currentBaseline.current = next;
			setBaseline(next);
			setDraft(next);
			setSaved(false);
		}
	}, [incomingKey, busy]);
	function update(field: SettingsField, value: string) {
		if (inFlight.current || !canWrite) return;
		const next = { ...current.current, [field]: value };
		current.current = next;
		setDraft(next);
		setSaved(false);
		setInvalidField(undefined);
		setError("");
	}
	function fail(field: SettingsField, text: string) {
		setInvalidField(field);
		setError(text);
		requestAnimationFrame(() => {
			const control = (
				document.getElementById(formId) as HTMLFormElement | null
			)?.elements.namedItem(field);
			if (control instanceof HTMLElement) control.focus();
		});
	}
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (inFlight.current || !canWrite) return;
		const submitted = plain(current.current);
		if (!submitted.workspaceName.trim() || bytes(submitted.workspaceName) > 120)
			return fail(
				"workspaceName",
				"Workspace name is required and must be 120 UTF-8 bytes or fewer.",
			);
		if (!submitted.timezone.trim() || bytes(submitted.timezone) > 80)
			return fail(
				"timezone",
				"Timezone is required and must be 80 UTF-8 bytes or fewer.",
			);
		if (!themes.some((theme) => theme === submitted.defaultTheme))
			return fail(
				"defaultTheme",
				"Choose an available workspace default theme.",
			);
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		setError("");
		setSaved(false);
		setInvalidField(undefined);
		try {
			const receipt = await onSave(submitted);
			requireCurrentSession(identity);
			if (!alive.current) return;
			const confirmed = plain(receipt);
			if (fingerprint(confirmed) !== fingerprint(submitted))
				throw new Error(
					"The response does not confirm the submitted workspace settings.",
				);
			current.current = confirmed;
			currentBaseline.current = confirmed;
			setBaseline(confirmed);
			setDraft(confirmed);
			setSaved(true);
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(
					`Could not confirm the settings save: ${message(cause)} Your draft is kept. Refresh the workspace to check the saved values before retrying an uncertain write.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	async function refresh() {
		if (inFlight.current) return;
		const identity = sessionIdentity();
		inFlight.current = true;
		setBusy(true);
		try {
			await onRefresh();
			requireCurrentSession(identity);
		} catch (cause) {
			if (alive.current && identity === sessionIdentity())
				setError(
					`Could not refresh workspace settings: ${message(cause)} Your draft is kept.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	function reload() {
		if (inFlight.current || readError) return;
		const next = plain(incoming.current);
		current.current = next;
		currentBaseline.current = next;
		observedIncoming.current = fingerprint(next);
		setBaseline(next);
		setDraft(next);
		setInvalidField(undefined);
		setError("");
		setSaved(false);
	}
	const zones = [
		...new Set(
			[
				draft.timezone,
				baseline.timezone,
				settings.timezone,
				"UTC",
				Intl.DateTimeFormat().resolvedOptions().timeZone,
				"Asia/Kolkata",
				"America/New_York",
				"Europe/London",
			].filter(Boolean),
		),
	];
	const fieldError = (field: SettingsField) =>
		invalidField === field ? error : undefined;
	return (
		<section
			className="grid min-w-0 gap-4"
			aria-label="Shared workspace settings"
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<h2 className="text-lg font-semibold">Workspace settings</h2>
					<p className="text-sm text-base-content/65">
						Shared defaults for the office. Saving does not change anyone’s
						browser theme preference.
					</p>
				</div>
				<Button
					className="btn-ghost btn-sm"
					disabled={busy}
					onClick={() => void refresh()}
				>
					Refresh workspace
				</Button>
			</div>
			{changed && (
				<Notice tone="warning">
					<div>
						<p>
							Workspace settings changed. Your local values are kept until you
							reload them.
						</p>
						<Button
							className="btn-sm mt-2"
							disabled={busy || Boolean(readError)}
							onClick={reload}
						>
							Reload settings
						</Button>
					</div>
				</Notice>
			)}
			{!canManage && (
				<Notice tone="info">
					Only an administrator can change shared workspace settings. Your local
					values remain visible.
				</Notice>
			)}
			{readError && (
				<Notice>
					{readError} Your draft is kept. Refresh the workspace before saving.
				</Notice>
			)}
			{error && !invalidField && <Notice>{error}</Notice>}
			{saved && <Notice tone="success">Workspace settings saved.</Notice>}
			<form id={formId} onSubmit={submit} noValidate className="grid gap-4">
				<fieldset disabled={busy || !canWrite} className="grid min-w-0 gap-4">
					<Field
						label="Workspace name"
						error={fieldError("workspaceName")}
						hint="Up to 120 UTF-8 bytes."
					>
						{(control) => (
							<input
								{...control}
								name="workspaceName"
								className="input input-bordered w-full"
								value={draft.workspaceName}
								maxLength={120}
								onChange={(event) =>
									update("workspaceName", event.target.value)
								}
							/>
						)}
					</Field>
					<Field
						label="Timezone"
						error={fieldError("timezone")}
						hint="The stored timezone is preserved, including named zones outside this list. Unavailable legacy values are never rewritten automatically."
					>
						{(control) => (
							<select
								{...control}
								name="timezone"
								className="select select-bordered w-full"
								value={draft.timezone}
								onChange={(event) => update("timezone", event.target.value)}
							>
								{!draft.timezone && <option value="">Choose a timezone</option>}
								{zones.map((zone) => (
									<option key={zone} value={zone}>
										{zone}
										{supportedZone(zone)
											? ""
											: " (unavailable in this browser)"}
									</option>
								))}
							</select>
						)}
					</Field>
					<Field
						label="Workspace default theme"
						error={fieldError("defaultTheme")}
						hint="Applies as the office default; your browser preference is separate."
					>
						{(control) => (
							<select
								{...control}
								name="defaultTheme"
								className="select select-bordered w-full"
								value={draft.defaultTheme}
								onChange={(event) => update("defaultTheme", event.target.value)}
							>
								{!themes.some((theme) => theme === draft.defaultTheme) && (
									<option value={draft.defaultTheme}>
										{draft.defaultTheme || "No theme"} (unavailable)
									</option>
								)}
								{themes.map((theme) => (
									<option key={theme} value={theme}>
										{theme}
									</option>
								))}
							</select>
						)}
					</Field>
					{canManage && (
						<Button
							type="submit"
							className="btn-primary justify-self-end"
							busy={busy}
							disabled={!canWrite}
						>
							Save workspace settings
						</Button>
					)}
				</fieldset>
			</form>
			{blocker.status === "blocked" && (
				<Dialog
					labelledBy={discardTitle}
					busy={busy}
					onClose={() => blocker.reset()}
				>
					<div className="modal-box max-w-md">
						<h2 id={discardTitle} className="text-xl font-semibold">
							Unsaved settings changes
						</h2>
						<p className="my-4">
							{busy
								? "Wait for the current request to finish. Your settings draft stays here."
								: "Leaving Settings discards these local changes. It does not undo an earlier save."}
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
		</section>
	);
}
