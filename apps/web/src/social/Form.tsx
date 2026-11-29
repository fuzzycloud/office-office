import type { FormEvent } from "react";
import type { ScheduledPost, Workspace } from "../api";
import { Button, Field } from "../ui/controls";
import { Notice } from "../ui/feedback";
import { analyzeSchedule, type ScheduleDraft } from "./time";

export type PostField = "connectionId" | "content" | "scheduledAt" | "status";

/** Plain editable fields; save intent and the observed version belong to the host. */
export default function PostForm({
	id,
	draft,
	schedule,
	workspace,
	disabled,
	invalidField,
	error,
	onChange,
	onScheduleChange,
	onSubmit,
}: {
	id: string;
	draft: ScheduledPost;
	schedule: ScheduleDraft;
	workspace: Workspace;
	disabled: boolean;
	invalidField?: PostField;
	error?: string;
	onChange: (changes: Partial<ScheduledPost>) => void;
	onScheduleChange: (changes: Partial<ScheduleDraft>) => void;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
	const analysis = analyzeSchedule(schedule.local, schedule.zone);
	const fieldError = (field: PostField) =>
		invalidField === field ? error : undefined;
	const knownChannel = workspace.connections.some(
		(channel) => channel.id === draft.connectionId,
	);
	return (
		<form
			id={id}
			aria-label="Post editor"
			onSubmit={onSubmit}
			noValidate
			className="grid min-h-0 gap-4 overflow-y-auto pr-1"
		>
			<fieldset disabled={disabled} className="grid min-w-0 gap-4">
				<Field label="Channel" error={fieldError("connectionId")}>
					{(control) => (
						<select
							{...control}
							name="connectionId"
							className="select select-bordered w-full"
							value={draft.connectionId}
							onChange={(event) =>
								onChange({ connectionId: event.target.value })
							}
						>
							<option value="">Choose a channel</option>
							{draft.connectionId && !knownChannel && (
								<option value={draft.connectionId}>Unavailable channel</option>
							)}
							{workspace.connections.map((channel) => (
								<option key={channel.id} value={channel.id}>
									{channel.name} · {channel.platform}
									{channel.demo ? " (sample)" : ""}
								</option>
							))}
						</select>
					)}
				</Field>
				<Field
					label="Post content"
					error={fieldError("content")}
					hint="Up to 3000 UTF-8 bytes. This saves a queue record; it does not publish."
				>
					{(control) => (
						<textarea
							{...control}
							name="content"
							className="textarea textarea-bordered min-h-32 w-full"
							value={draft.content}
							maxLength={3000}
							onChange={(event) => onChange({ content: event.target.value })}
						/>
					)}
				</Field>
				<Field
					label="Scheduled time"
					error={fieldError("scheduledAt")}
					hint={`Workspace timezone for this draft: ${schedule.zone.timeZone}. Queued posts need a schedule.`}
				>
					{(control) => (
						<input
							{...control}
							name="scheduledAt"
							type="datetime-local"
							className="input input-bordered w-full"
							value={schedule.local}
							onChange={(event) =>
								onScheduleChange({
									local: event.target.value,
									occurrence: undefined,
								})
							}
						/>
					)}
				</Field>
				{schedule.zone.fallback && (
					<Notice tone="warning">
						The workspace timezone “{schedule.zone.requested}” is unavailable.
						This draft uses UTC.
					</Notice>
				)}
				{schedule.originalInstant && !schedule.originalLocal && (
					<Notice tone="warning">
						The saved scheduled time is invalid. Choose a replacement or
						explicitly clear the schedule.
					</Notice>
				)}
				{analysis.kind === "gap" && <Notice>{analysis.message}</Notice>}
				{analysis.kind === "repeated" && (
					<Field
						label="Schedule occurrence"
						hint={`This time occurs twice in ${schedule.zone.timeZone}. An unchanged saved time keeps its original instant; a new time needs an explicit choice.`}
					>
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								value={schedule.occurrence ?? ""}
								onChange={(event) =>
									onScheduleChange({
										occurrence:
											event.target.value === "earlier" ||
											event.target.value === "later"
												? event.target.value
												: undefined,
									})
								}
							>
								<option value="">Choose an occurrence</option>
								<option value="earlier">
									Earlier occurrence (UTC{analysis.earlier.offset})
								</option>
								<option value="later">
									Later occurrence (UTC{analysis.later.offset})
								</option>
							</select>
						)}
					</Field>
				)}
				{(schedule.local || schedule.originalInstant) && (
					<Button
						className="btn-ghost btn-sm justify-self-start"
						onClick={() =>
							onScheduleChange({
								originalInstant: "",
								originalLocal: "",
								local: "",
								occurrence: undefined,
							})
						}
					>
						Clear schedule
					</Button>
				)}
				<Field label="Status" error={fieldError("status")}>
					{(control) => (
						<select
							{...control}
							name="status"
							className="select select-bordered w-full"
							value={draft.status}
							onChange={(event) => onChange({ status: event.target.value })}
						>
							<option value="draft">Draft</option>
							<option value="queued">Queued</option>
							<option value="needs_review">Needs review</option>
						</select>
					)}
				</Field>
			</fieldset>
		</form>
	);
}
