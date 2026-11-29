import { Code, ConnectError } from "@connectrpc/connect";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import type { Board, Customer, Member, Project, Task } from "../api";
import { Button, Field } from "../ui/controls";
import { Dialog } from "../ui/Dialog";

type EditorProps<T> = {
	onSave: (value: T) => Promise<unknown>;
	onReload: (id: string) => Promise<T>;
	onClose: () => void;
};

/** Capture the observed record once; only an explicit reload may replace it. */
function useEditor<T extends { id: string }>(
	initial: T,
	kind: string,
	props: EditorProps<T>,
	onReloaded?: (record: T) => void,
) {
	const [value, setValue] = useState(() => structuredClone(initial));
	const [busy, setBusy] = useState(false);
	const inFlight = useRef(false);
	const [error, setError] = useState("");
	const [conflict, setConflict] = useState(false);
	async function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (inFlight.current) return;
		inFlight.current = true;
		setBusy(true);
		setError("");
		try {
			await props.onSave(value);
			props.onClose();
		} catch (cause) {
			const stale =
				cause instanceof ConnectError && cause.code === Code.Aborted;
			setConflict(stale);
			setError(
				stale
					? `This ${kind} changed since you opened it. Your draft is still here.`
					: `${cause instanceof Error ? cause.message : "Save failed."} Your draft is still here.`,
			);
		} finally {
			inFlight.current = false;
			setBusy(false);
		}
	}
	async function reload() {
		if (inFlight.current || !value.id) return;
		inFlight.current = true;
		setBusy(true);
		try {
			const latest = await props.onReload(value.id);
			if (latest.id !== value.id)
				throw new Error("The reload returned a different record.");
			setValue(structuredClone(latest));
			onReloaded?.(latest);
			setError("");
			setConflict(false);
		} catch (cause) {
			setError(
				`${cause instanceof Error ? cause.message : "Reload failed."} Your draft is still here.`,
			);
		} finally {
			inFlight.current = false;
			setBusy(false);
		}
	}
	return { value, setValue, busy, error, conflict, save, reload };
}

type EditorState = {
	busy: boolean;
	error: string;
	conflict: boolean;
	save: (event: FormEvent<HTMLFormElement>) => Promise<void>;
	reload: () => Promise<void>;
};
function EditorForm({
	title,
	kind,
	action,
	state,
	onClose,
	children,
}: {
	title: string;
	kind: string;
	action: string;
	state: EditorState;
	onClose: () => void;
	children: ReactNode;
}) {
	const id = useId();
	return (
		<Dialog labelledBy={`${id}-title`} busy={state.busy} onClose={onClose}>
			<div className="modal-box project-editor max-w-xl">
				<h2 id={`${id}-title`} className="text-xl font-semibold">
					{title}
				</h2>
				<form className="mt-4 grid gap-4" onSubmit={state.save}>
					{state.error && (
						<div role="alert" className="alert alert-error">
							{state.error}
						</div>
					)}
					{state.conflict && (
						<div className="grid gap-2 text-sm">
							<p>
								Reloading replaces your unsaved draft with the latest saved{" "}
								{kind}.
							</p>
							<Button
								className="btn-outline btn-sm justify-self-start"
								disabled={state.busy}
								onClick={() => void state.reload()}
							>
								Reload latest {kind}
							</Button>
						</div>
					)}
					<fieldset disabled={state.busy} className="grid min-w-0 gap-4">
						{children}
					</fieldset>
					<div className="modal-action">
						<Button
							className="btn-ghost"
							disabled={state.busy}
							onClick={onClose}
						>
							Cancel
						</Button>
						<Button type="submit" className="btn-primary" busy={state.busy}>
							{state.busy ? "Saving…" : action}
						</Button>
					</div>
				</form>
			</div>
		</Dialog>
	);
}

export function TaskEditor({
	task,
	members,
	columns,
	...props
}: EditorProps<Task> & { task: Task; members: Member[]; columns: string[] }) {
	const state = useEditor(task, "task", props);
	const { value, setValue } = state;
	function update<K extends keyof Task>(key: K, next: Task[K]) {
		setValue((current) => ({ ...current, [key]: next }));
	}
	return (
		<EditorForm
			title={task.id ? "Edit task" : "Add task"}
			kind="task"
			action={task.id ? "Save task" : "Create task"}
			state={state}
			onClose={props.onClose}
		>
			<Field label="Task title">
				{(control) => (
					<input
						{...control}
						className="input input-bordered w-full"
						required
						pattern=".*\S.*"
						value={value.title}
						onChange={(event) => update("title", event.target.value)}
					/>
				)}
			</Field>
			<Field label="Description">
				{(control) => (
					<textarea
						{...control}
						className="textarea textarea-bordered w-full"
						rows={3}
						value={value.description}
						onChange={(event) => update("description", event.target.value)}
					/>
				)}
			</Field>
			<div className="grid gap-4 sm:grid-cols-2">
				<Field label="Owner">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={value.assigneeId}
							onChange={(event) => update("assigneeId", event.target.value)}
						>
							<option value="">Unassigned</option>
							{members
								.filter(
									(member) =>
										member.status === "active" ||
										member.id === value.assigneeId,
								)
								.map((member) => (
									<option key={member.id} value={member.id}>
										{member.name}
									</option>
								))}
						</select>
					)}
				</Field>
				<Field label="Priority">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={value.priority}
							onChange={(event) => update("priority", event.target.value)}
						>
							{["low", "medium", "high", "urgent"].map((priority) => (
								<option key={priority}>{priority}</option>
							))}
						</select>
					)}
				</Field>
				<Field label="Column">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={value.column}
							onChange={(event) => update("column", event.target.value)}
						>
							{columns.map((column) => (
								<option key={column}>{column}</option>
							))}
						</select>
					)}
				</Field>
				<Field label="Due date">
					{(control) => (
						<input
							{...control}
							type="date"
							className="input input-bordered w-full"
							value={value.dueDate}
							onChange={(event) => update("dueDate", event.target.value)}
						/>
					)}
				</Field>
			</div>
		</EditorForm>
	);
}

export function ProjectEditor({
	project,
	members,
	customers,
	...props
}: EditorProps<Project> & {
	project: Project;
	members: Member[];
	customers: Customer[];
}) {
	const state = useEditor(project, "project", props);
	const { value, setValue } = state;
	function update<K extends keyof Project>(key: K, next: Project[K]) {
		setValue((current) => ({ ...current, [key]: next }));
	}
	return (
		<EditorForm
			title={project.id ? "Edit project" : "Add project"}
			kind="project"
			action={project.id ? "Save project" : "Create project"}
			state={state}
			onClose={props.onClose}
		>
			<Field label="Project name">
				{(control) => (
					<input
						{...control}
						className="input input-bordered w-full"
						required
						pattern=".*\S.*"
						value={value.name}
						onChange={(event) => update("name", event.target.value)}
					/>
				)}
			</Field>
			<Field label="Customer">
				{(control) => (
					<select
						{...control}
						className="select select-bordered w-full"
						value={value.customerId}
						onChange={(event) => update("customerId", event.target.value)}
					>
						<option value="">Internal</option>
						{customers.map((customer) => (
							<option key={customer.id} value={customer.id}>
								{customer.company || customer.name}
							</option>
						))}
					</select>
				)}
			</Field>
			<Field label="Owner">
				{(control) => (
					<select
						{...control}
						className="select select-bordered w-full"
						value={value.ownerId}
						onChange={(event) => update("ownerId", event.target.value)}
					>
						<option value="">Unassigned</option>
						{members
							.filter(
								(member) =>
									member.status === "active" || member.id === value.ownerId,
							)
							.map((member) => (
								<option key={member.id} value={member.id}>
									{member.name}
								</option>
							))}
					</select>
				)}
			</Field>
			<Field label="Status">
				{(control) => (
					<select
						{...control}
						className="select select-bordered w-full"
						value={value.status}
						onChange={(event) => update("status", event.target.value)}
					>
						{["active", "on_hold", "completed", "archived"].map((status) => (
							<option key={status} value={status}>
								{status.replaceAll("_", " ")}
							</option>
						))}
					</select>
				)}
			</Field>
			<Field label="Summary">
				{(control) => (
					<textarea
						{...control}
						className="textarea textarea-bordered w-full"
						rows={3}
						value={value.summary}
						onChange={(event) => update("summary", event.target.value)}
					/>
				)}
			</Field>
			<Field label="Target date">
				{(control) => (
					<input
						{...control}
						type="date"
						className="input input-bordered w-full"
						value={value.targetDate}
						onChange={(event) => update("targetDate", event.target.value)}
					/>
				)}
			</Field>
		</EditorForm>
	);
}

export function BoardEditor({
	board,
	...props
}: EditorProps<Board> & { board: Board }) {
	const [columnsText, setColumnsText] = useState(() =>
		board.columns.join("\n"),
	);
	const state = useEditor(board, "board", props, (latest) =>
		setColumnsText(latest.columns.join("\n")),
	);
	const { value, setValue } = state;
	return (
		<EditorForm
			title={board.id ? "Edit board" : "New board"}
			kind="board"
			action={board.id ? "Save board" : "Create board"}
			state={state}
			onClose={props.onClose}
		>
			<Field label="Board name">
				{(control) => (
					<input
						{...control}
						className="input input-bordered w-full"
						required
						pattern=".*\S.*"
						value={value.name}
						onChange={(event) =>
							setValue((current) => ({ ...current, name: event.target.value }))
						}
					/>
				)}
			</Field>
			<Field label="Columns, one per line">
				{(control) => (
					<textarea
						{...control}
						className="textarea textarea-bordered w-full"
						required
						rows={4}
						value={columnsText}
						onChange={(event) => {
							const text = event.target.value;
							const columns = text
								.split("\n")
								.map((column) => column.trim())
								.filter(Boolean);
							setColumnsText(text);
							setValue((current) => ({ ...current, columns }));
						}}
					/>
				)}
			</Field>
		</EditorForm>
	);
}
