import type { Member, Task } from "../api";
import { Button } from "../ui/controls";

export type TaskViewsProps = {
	tasks: Task[];
	members: Member[];
	columns: string[];
	view: "list" | "board";
	canEdit: boolean;
	busy: boolean;
	onOpen: (task: Task) => void;
	onEdit: (task: Task) => void;
	onMove: (task: Task, column: string) => void;
};

export function TaskViews({
	tasks,
	members,
	columns,
	view,
	canEdit,
	busy,
	onOpen,
	onEdit,
	onMove,
}: TaskViewsProps) {
	const owner = (task: Task) =>
		members.find((member) => member.id === task.assigneeId)?.name ||
		(task.assigneeId ? "Assigned teammate" : "Unassigned");
	function move(task: Task, column: string) {
		if (canEdit && !busy && columns.includes(column) && task.column !== column)
			onMove(task, column);
	}
	function actions(task: Task) {
		if (!canEdit) return null;
		return (
			<div className="project-task-actions flex flex-wrap items-center gap-2">
				<Button
					className="btn-ghost btn-sm"
					aria-label={`Edit task: ${task.title}`}
					disabled={busy}
					onClick={() => onEdit(task)}
				>
					Edit
				</Button>
				<select
					className="select select-bordered select-sm task-move"
					aria-label={`Move ${task.title} to column`}
					value={task.column}
					disabled={busy}
					onChange={(event) => move(task, event.target.value)}
				>
					{columns.map((column) => (
						<option key={column}>{column}</option>
					))}
				</select>
			</div>
		);
	}
	function open(task: Task) {
		return (
			<div className="task-main office-summary text-left">
				<button
					type="button"
					className="task-title office-summary-action text-left"
					data-task-id={task.id}
					aria-label={`Open task: ${task.title}`}
					onClick={() => onOpen(task)}
				>
					<span className="task-title-text">{task.title}</span>
				</button>
				{task.description && (
					<span className="task-description">{task.description}</span>
				)}
				<span className="task-comment-count">
					{task.commentCount ?? 0} comments
				</span>
			</div>
		);
	}
	if (view === "list")
		return (
			<div className="project-task-table overflow-x-auto">
				<table
					className="table table-sm"
					aria-label="Board tasks"
					aria-busy={busy}
				>
					<thead>
						<tr>
							<th scope="col">Task</th>
							<th scope="col">Column</th>
							<th scope="col">Owner</th>
							<th scope="col">Priority</th>
							<th scope="col">Due date</th>
							{canEdit && <th scope="col">Actions</th>}
						</tr>
					</thead>
					<tbody>
						{tasks.map((task) => (
							<tr key={task.id}>
								<td>{open(task)}</td>
								<td>{task.column}</td>
								<td>{owner(task)}</td>
								<td>{task.priority}</td>
								<td>{task.dueDate || "No due date"}</td>
								{canEdit && <td>{actions(task)}</td>}
							</tr>
						))}
					</tbody>
				</table>
				{!tasks.length && (
					<p role="status" className="p-4 text-sm text-base-content/65">
						No tasks match this view.
					</p>
				)}
			</div>
		);
	return (
		<div className="board-columns project-task-board" aria-busy={busy}>
			{columns.map((column) => {
				const columnTasks = tasks.filter((task) => task.column === column);
				return (
					<section
						key={column}
						className="board-column"
						aria-label={`${column}, ${columnTasks.length} tasks`}
						onDragOver={(event) => {
							if (canEdit && !busy) {
								event.preventDefault();
								event.dataTransfer.dropEffect = "move";
							}
						}}
						onDrop={(event) => {
							event.preventDefault();
							const task = tasks.find(
								(item) => item.id === event.dataTransfer.getData("text/plain"),
							);
							if (task) move(task, column);
						}}
					>
						<div className="column-heading">
							<h3>{column}</h3>
							<span>{columnTasks.length}</span>
						</div>
						<div className="column-tasks">
							{columnTasks.map((task) => (
								<article
									key={task.id}
									className="task-row"
									draggable={canEdit && !busy}
									onDragStart={(event) => {
										if (
											!canEdit ||
											busy ||
											(event.target as HTMLElement).closest(
												"select,.project-task-actions",
											)
										) {
											event.preventDefault();
											return;
										}
										event.dataTransfer.effectAllowed = "move";
										event.dataTransfer.setData("text/plain", task.id);
									}}
								>
									{open(task)}
									<div className="task-detail">
										<span>{task.priority}</span>
										<span>{owner(task)}</span>
									</div>
									<div className="task-due">
										{task.dueDate || "No due date"}
									</div>
									{actions(task)}
								</article>
							))}
						</div>
					</section>
				);
			})}
		</div>
	);
}

export default TaskViews;
