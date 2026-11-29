import type { FormEvent } from "react";
import type { Project, Task } from "../api";
import { Button, Field } from "../ui/controls";
import { safeReportUrl } from "./Body";
import type { ReportDraft } from "./draft";
import type { ReportField } from "./validation";

export type ReportFormProps = {
	id: string;
	draft: ReportDraft;
	projects: Project[];
	tasks: Task[];
	disabled: boolean;
	invalidField?: ReportField;
	error?: string;
	sourceTitle: string;
	sourceUrl: string;
	onChange: (changes: Partial<ReportDraft>) => void;
	onSourceChange: (changes: { title?: string; url?: string }) => void;
	onAddSource: () => void;
	onRemoveSource: (index: number) => void;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

/** Controlled editable content; the host owns observed revisions and save lifecycle. */
export default function ReportForm({
	id,
	draft,
	projects,
	tasks,
	disabled,
	invalidField,
	error,
	sourceTitle,
	sourceUrl,
	onChange,
	onSourceChange,
	onAddSource,
	onRemoveSource,
	onSubmit,
}: ReportFormProps) {
	const sourceOccurrences = new Map<string, number>();
	const fieldError = (field: ReportField) =>
		invalidField === field ? error : undefined;
	const availableTasks = tasks.filter(
		(task) =>
			!draft.projectId ||
			task.projectId === draft.projectId ||
			task.id === draft.taskId,
	);
	const missingProject =
		draft.projectId &&
		!projects.some((project) => project.id === draft.projectId);
	const missingTask =
		draft.taskId && !tasks.some((task) => task.id === draft.taskId);
	return (
		<form
			id={id}
			aria-label="Report editor"
			onSubmit={onSubmit}
			className="report-editor"
		>
			<fieldset
				disabled={disabled}
				className="report-editor-fields grid min-w-0 gap-4"
			>
				<div className="report-form-grid grid min-w-0 gap-4 sm:grid-cols-2">
					<Field label="Report title" error={fieldError("title")}>
						{(control) => (
							<input
								{...control}
								className="input input-bordered w-full"
								name="title"
								value={draft.title}
								required
								maxLength={160}
								onChange={(event) => onChange({ title: event.target.value })}
							/>
						)}
					</Field>
					<Field label="Topic" error={fieldError("topic")}>
						{(control) => (
							<input
								{...control}
								className="input input-bordered w-full"
								name="topic"
								value={draft.topic}
								maxLength={120}
								onChange={(event) => onChange({ topic: event.target.value })}
							/>
						)}
					</Field>
					<Field label="Reporting period" error={fieldError("period")}>
						{(control) => (
							<input
								{...control}
								className="input input-bordered w-full"
								name="period"
								value={draft.period}
								maxLength={80}
								placeholder="e.g. Q2 2026"
								onChange={(event) => onChange({ period: event.target.value })}
							/>
						)}
					</Field>
					<Field label="Report type" error={fieldError("kind")}>
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								name="kind"
								value={draft.kind}
								onChange={(event) => onChange({ kind: event.target.value })}
							>
								<option value="research">Research</option>
								<option value="competitor_review">Competitor review</option>
							</select>
						)}
					</Field>
					<Field label="Status" error={fieldError("status")}>
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								name="status"
								value={draft.status}
								onChange={(event) => onChange({ status: event.target.value })}
							>
								<option value="draft">Draft</option>
								<option value="published">Published</option>
							</select>
						)}
					</Field>
					<Field label="Project" error={fieldError("projectId")}>
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								name="projectId"
								value={draft.projectId}
								onChange={(event) =>
									onChange({ projectId: event.target.value, taskId: "" })
								}
							>
								<option value="">No project</option>
								{missingProject && (
									<option value={draft.projectId}>Unavailable project</option>
								)}
								{projects.map((project) => (
									<option key={project.id} value={project.id}>
										{project.name}
									</option>
								))}
							</select>
						)}
					</Field>
					<Field label="Task" error={fieldError("taskId")}>
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								name="taskId"
								value={draft.taskId}
								onChange={(event) => {
									const task = tasks.find(
										(item) => item.id === event.target.value,
									);
									onChange({
										taskId: event.target.value,
										...(task ? { projectId: task.projectId } : {}),
									});
								}}
							>
								<option value="">No task</option>
								{missingTask && (
									<option value={draft.taskId}>Unavailable task</option>
								)}
								{availableTasks.map((task) => (
									<option key={task.id} value={task.id}>
										{task.title}
									</option>
								))}
							</select>
						)}
					</Field>
				</div>
				<Field
					label="Short summary"
					error={fieldError("summary")}
					hint="Up to 2000 UTF-8 bytes."
				>
					{(control) => (
						<textarea
							{...control}
							className="textarea textarea-bordered min-h-20 w-full"
							name="summary"
							value={draft.summary}
							maxLength={2000}
							onChange={(event) => onChange({ summary: event.target.value })}
						/>
					)}
				</Field>
				<Field
					label="Report content"
					error={fieldError("body")}
					hint="Plain text or Markdown. Up to 200000 UTF-8 bytes."
				>
					{(control) => (
						<textarea
							{...control}
							className="textarea textarea-bordered report-body-input min-h-64 w-full"
							name="body"
							value={draft.body}
							maxLength={200000}
							placeholder="Use # headings, bullets and source links to organize your findings."
							onChange={(event) => onChange({ body: event.target.value })}
						/>
					)}
				</Field>
				<section className="report-sources-editor" aria-label="Report sources">
					<h3 className="mb-2 font-semibold">Sources</h3>
					<ul className="grid gap-2">
						{draft.sources.map((source, index) => {
							const href = safeReportUrl(source.url);
							const sourceKey = JSON.stringify([source.title, source.url]);
							const occurrence = (sourceOccurrences.get(sourceKey) ?? 0) + 1;
							sourceOccurrences.set(sourceKey, occurrence);
							return (
								<li
									key={`${sourceKey}:${occurrence}`}
									className="report-source-edit flex min-w-0 items-start justify-between gap-3"
								>
									{href ? (
										<a
											href={href}
											target="_blank"
											rel="noreferrer"
											className="link min-w-0 break-words"
										>
											{source.title || source.url}
										</a>
									) : (
										<span className="min-w-0 break-words">
											{source.title}: {source.url}
										</span>
									)}
									<Button
										className="btn-ghost btn-sm shrink-0"
										aria-label={`Remove ${source.title}`}
										disabled={disabled}
										onClick={() => onRemoveSource(index)}
									>
										Remove
									</Button>
								</li>
							);
						})}
					</ul>
					<p className="my-2 text-sm text-base-content/65">
						{draft.sources.length} of 30 sources. Add ordinary HTTP or HTTPS
						links without embedded credentials.
					</p>
					<div className="report-source-add grid min-w-0 gap-3 sm:grid-cols-2">
						<Field label="Source title" error={fieldError("sourceTitle")}>
							{(control) => (
								<input
									{...control}
									className="input input-bordered w-full"
									name="sourceTitle"
									value={sourceTitle}
									maxLength={200}
									onChange={(event) =>
										onSourceChange({ title: event.target.value })
									}
								/>
							)}
						</Field>
						<Field label="Source URL" error={fieldError("sourceUrl")}>
							{(control) => (
								<input
									{...control}
									type="url"
									className="input input-bordered w-full"
									name="sourceUrl"
									value={sourceUrl}
									maxLength={2048}
									placeholder="https://…"
									onChange={(event) =>
										onSourceChange({ url: event.target.value })
									}
								/>
							)}
						</Field>
						<Button
							className="btn-outline btn-sm justify-self-start"
							disabled={
								disabled ||
								draft.sources.length >= 30 ||
								!sourceTitle.trim() ||
								!safeReportUrl(sourceUrl.trim())
							}
							onClick={onAddSource}
						>
							Add source
						</Button>
					</div>
				</section>
			</fieldset>
		</form>
	);
}
