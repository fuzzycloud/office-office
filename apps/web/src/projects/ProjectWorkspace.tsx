import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
	type Board,
	getBoard,
	getProject,
	getTask,
	type Project,
	saveBoard,
	saveProject,
	saveTask,
	type Task,
	type Workspace,
} from "../api";
import ProjectDiscussion from "../ProjectDiscussion";
import TaskDetails from "../TaskDetails";
import { Button, Field } from "../ui/controls";
import { Empty, Loading, Notice } from "../ui/feedback";
import { TabPanel, Tabs } from "../ui/Tabs";
import { BoardEditor, ProjectEditor, TaskEditor } from "./Editors";
import GitHubConnection from "./GitHubConnection";
import type { ProjectSearch } from "./search";
import { TaskViews } from "./TaskViews";
import "./projects.css";

const newProject = (): Project => ({
	id: "",
	name: "",
	customerId: "",
	ownerId: "",
	status: "active",
	summary: "",
	targetDate: "",
	revision: 0,
});

/** Coordinates URL selection and authenticated writes; views and forms own no transport. */
export default function ProjectWorkspace({
	workspace,
	canEdit,
	canReadReports,
}: {
	workspace: Workspace;
	canEdit: boolean;
	canReadReports: boolean;
}) {
	const search = useSearch({ from: "/projects" });
	const navigate = useNavigate({ from: "/projects" });
	const cache = useQueryClient();
	const [projectDraft, setProjectDraft] = useState<Project | null>(null);
	const [boardDraft, setBoardDraft] = useState<Board | null>(null);
	const [taskDraft, setTaskDraft] = useState<Task | null>(null);
	const [githubProject, setGithubProject] = useState("");
	const [moving, setMoving] = useState(false);
	const [moveError, setMoveError] = useState("");
	const opener = useRef<HTMLElement | null>(null);
	const patch = (value: Partial<ProjectSearch>, replace = false) =>
		void navigate({
			search: (old) => ({ ...old, ...value }),
			replace,
			resetScroll: false,
		});
	const sourceTask = useQuery({
		queryKey: ["project-task", search.sourceId],
		queryFn: () => getTask(search.sourceId ?? ""),
		enabled: search.sourceKind === "task" && !!search.sourceId,
		retry: false,
	});
	const sourceBoard = useQuery({
		queryKey: ["project-board", search.sourceId],
		queryFn: () => getBoard(search.sourceId ?? ""),
		enabled: search.sourceKind === "board" && !!search.sourceId,
		retry: false,
	});
	const linkedTask =
		search.sourceKind === "task"
			? (workspace.tasks.find((t) => t.id === search.sourceId) ??
				sourceTask.data)
			: undefined;
	const linkedBoard =
		search.sourceKind === "board"
			? (workspace.boards.find((b) => b.id === search.sourceId) ??
				sourceBoard.data)
			: undefined;
	const projects = workspace.projects.filter(
		(p) => !search.status || p.status === search.status,
	);
	const projectId =
		search.projectId ??
		linkedTask?.projectId ??
		linkedBoard?.projectId ??
		(search.sourceKind === "project"
			? (search.sourceId ?? "missing-project")
			: search.sourceKind === "board"
				? "missing-board-project"
				: undefined);
	const requestedProject = projectId
		? projects.find((p) => p.id === projectId)
		: projects[0];
	const project =
		search.sourceKind === "project" && requestedProject?.id !== search.sourceId
			? undefined
			: requestedProject;
	useEffect(() => {
		setGithubProject((open) => (open === project?.id ? open : ""));
	}, [project?.id]);
	const boards = workspace.boards.filter((b) => b.projectId === project?.id);
	const boardId =
		search.boardId ??
		linkedTask?.boardId ??
		linkedBoard?.id ??
		(search.sourceKind === "board"
			? (search.sourceId ?? "missing-board")
			: undefined);
	const board = boardId ? boards.find((b) => b.id === boardId) : boards[0];
	const task =
		linkedTask &&
		linkedTask.projectId === project?.id &&
		linkedTask.boardId === board?.id
			? linkedTask
			: undefined;
	const invalidTask =
		search.sourceKind === "task" &&
		(!search.sourceId ||
			(!sourceTask.isPending && !task) ||
			(!!linkedTask && !task));
	const invalidBoard =
		search.sourceKind === "board" &&
		(!search.sourceId ||
			(!sourceBoard.isPending &&
				(!linkedBoard || linkedBoard.id !== board?.id)));
	const sourceLoading =
		!!search.sourceId &&
		((search.sourceKind === "task" && sourceTask.isPending && !linkedTask) ||
			(search.sourceKind === "board" && sourceBoard.isPending && !linkedBoard));
	const invalidProject =
		search.sourceKind === "project" && (!search.sourceId || !project);
	const allTasks = workspace.tasks.filter((t) => t.boardId === board?.id);
	const tasks = allTasks.filter(
		(t) =>
			(!search.q ||
				`${t.title} ${t.description}`
					.toLowerCase()
					.includes(search.q.toLowerCase())) &&
			(!search.priority || t.priority === search.priority) &&
			(!search.owner ||
				(search.owner === "unassigned"
					? !t.assigneeId
					: t.assigneeId === search.owner)),
	);
	const taskView =
		search.view ?? (search.sourceKind === "board" ? "board" : "list");
	const members = workspace.members;
	const refresh = async () => {
		await Promise.all([
			cache.invalidateQueries({ queryKey: ["workspace"] }),
			cache.invalidateQueries({ queryKey: ["project-task"] }),
			cache.invalidateQueries({ queryKey: ["project-board"] }),
		]);
	};
	const persistTask = async (value: Task) => {
		const result = await saveTask(value);
		await refresh();
		return result;
	};
	const closeTask = () => {
		patch({ sourceKind: undefined, sourceId: undefined, revision: undefined });
		requestAnimationFrame(() => {
			const row = Array.from(
				document.querySelectorAll<HTMLButtonElement>("button[data-task-id]"),
			).find((element) => element.dataset.taskId === search.sourceId);
			(opener.current?.isConnected ? opener.current : row)?.focus();
		});
	};
	const changeContext = (value: Partial<ProjectSearch>) => {
		setBoardDraft(null);
		setTaskDraft(null);
		setMoveError("");
		patch({
			...value,
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
		});
	};
	// Route history can change context without running the selector callback.
	// biome-ignore lint/correctness/useExhaustiveDependencies: context changes intentionally discard drafts tied to the old board.
	useEffect(() => {
		setBoardDraft(null);
		setTaskDraft(null);
		setMoveError("");
	}, [project?.id, board?.id]);
	async function moveTask(value: Task, column: string) {
		if (moving || column === value.column) return;
		setMoving(true);
		setMoveError("");
		try {
			await persistTask({ ...value, column });
		} catch (error) {
			setMoveError(
				error instanceof Error
					? error.message
					: "Task could not be moved. Reload before trying again.",
			);
		} finally {
			setMoving(false);
		}
	}
	const editorProject =
		projectDraft ?? (search.create === "project" ? newProject() : null);
	return (
		<div className={`project-workspace ${task ? "has-task-detail" : ""}`}>
			<section
				className="project-workspace-main"
				aria-label="Project workspace"
			>
				<div className="project-selectors">
					<Field label="Project">
						{(control) => (
							<select
								{...control}
								className="select select-bordered select-sm"
								value={project?.id ?? ""}
								onChange={(e) =>
									changeContext({
										projectId: e.target.value,
										boardId: undefined,
									})
								}
							>
								<option value="" disabled>
									Select a project
								</option>
								{projects.map((p) => (
									<option key={p.id} value={p.id}>
										{p.name}
									</option>
								))}
							</select>
						)}
					</Field>
					<Field label="Board">
						{(control) => (
							<select
								{...control}
								className="select select-bordered select-sm"
								value={board?.id ?? ""}
								onChange={(e) =>
									changeContext({
										projectId: project?.id,
										boardId: e.target.value,
									})
								}
							>
								<option value="" disabled>
									Select a board
								</option>
								{boards.map((b) => (
									<option key={b.id} value={b.id}>
										{b.name}
									</option>
								))}
							</select>
						)}
					</Field>
					<Field label="Project status">
						{(control) => (
							<select
								{...control}
								className="select select-bordered select-sm"
								value={search.status ?? ""}
								onChange={(e) =>
									changeContext({
										status:
											(e.target.value as ProjectSearch["status"]) || undefined,
										projectId: undefined,
										boardId: undefined,
									})
								}
							>
								<option value="">All projects</option>
								{["active", "on_hold", "completed", "archived"].map((s) => (
									<option key={s} value={s}>
										{s.replaceAll("_", " ")}
									</option>
								))}
							</select>
						)}
					</Field>
				</div>
				{sourceLoading && <Loading label="Opening linked work" />}
				{invalidTask && (
					<div role="alert" className="alert alert-warning">
						<span>
							Task unavailable. This link may be missing or belong to another
							board.
						</span>
						<Button className="btn-sm" onClick={closeTask}>
							Clear task link
						</Button>
					</div>
				)}
				{invalidBoard && (
					<div role="alert" className="alert alert-warning">
						<span>Board unavailable. Select a board or clear this link.</span>
						<Button className="btn-sm" onClick={closeTask}>
							Clear board link
						</Button>
					</div>
				)}
				{invalidProject && (
					<div role="alert" className="alert alert-warning">
						<span>
							Project unavailable. Select a project or clear this link.
						</span>
						<Button className="btn-sm" onClick={closeTask}>
							Clear project link
						</Button>
					</div>
				)}

				{project ? (
					<>
						<header className="project-heading">
							<div>
								<h2>{project.name}</h2>
								<p>{project.summary || "No project summary yet."}</p>
								<p className="project-metadata">
									{workspace.customers.find((c) => c.id === project.customerId)
										?.company || "Internal"}{" "}
									·{" "}
									{members.find((m) => m.id === project.ownerId)?.name ||
										"Unassigned"}
									{project.targetDate && ` · Target ${project.targetDate}`}
								</p>
							</div>
							<div className="flex shrink-0 flex-wrap gap-2">
								<Button
									className="btn-ghost btn-sm"
									onClick={() => setGithubProject(project.id)}
								>
									GitHub connection
								</Button>
								{canEdit && (
									<Button
										className="btn-ghost btn-sm"
										onClick={() => setProjectDraft({ ...project })}
									>
										Edit project
									</Button>
								)}
							</div>
						</header>
						{githubProject === project.id && (
							<GitHubConnection
								key={`github:${project.id}`}
								projectId={project.id}
								workspace={workspace}
								onClose={() => setGithubProject("")}
							/>
						)}
						<div className="project-view-actions">
							<Tabs
								id="project-task-view"
								label="Task view"
								items={[
									{ value: "list", label: "List" },
									{ value: "board", label: "Board" },
								]}
								value={taskView}
								onValueChange={(value) => patch({ view: value }, true)}
							/>
							<div className="flex flex-wrap gap-2">
								{canEdit && board && (
									<>
										<Button
											className="btn-ghost btn-sm"
											onClick={() =>
												setBoardDraft({ ...board, columns: [...board.columns] })
											}
										>
											Edit board
										</Button>
										<Button
											className="btn-primary btn-sm"
											onClick={() =>
												setTaskDraft({
													id: "",
													projectId: project.id,
													boardId: board.id,
													column: board.columns[0] ?? "Backlog",
													title: "",
													description: "",
													assigneeId: "",
													priority: "medium",
													dueDate: "",
													revision: 0,
												})
											}
										>
											Add task
										</Button>
									</>
								)}
								{canEdit && (
									<Button
										className="btn-ghost btn-sm"
										onClick={() =>
											setBoardDraft({
												id: "",
												projectId: project.id,
												name: "",
												columns: ["Backlog", "In progress", "Review", "Done"],
												revision: 0,
											})
										}
									>
										New board
									</Button>
								)}
							</div>
						</div>
						{board ? (
							<>
								<fieldset
									className="project-filters"
									aria-label="Filter board tasks"
								>
									<Field label="Search tasks">
										{(control) => (
											<input
												{...control}
												className="input input-bordered input-sm"
												value={search.q ?? ""}
												placeholder="Title or description"
												onChange={(e) =>
													patch({ q: e.target.value || undefined }, true)
												}
											/>
										)}
									</Field>
									<Field label="Owner">
										{(control) => (
											<select
												{...control}
												className="select select-bordered select-sm"
												value={search.owner ?? ""}
												onChange={(e) =>
													patch({ owner: e.target.value || undefined }, true)
												}
											>
												<option value="">All owners</option>
												<option value="unassigned">Unassigned</option>
												{members.map((m) => (
													<option key={m.id} value={m.id}>
														{m.name}
													</option>
												))}
											</select>
										)}
									</Field>
									<Field label="Priority">
										{(control) => (
											<select
												{...control}
												className="select select-bordered select-sm"
												value={search.priority ?? ""}
												onChange={(e) =>
													patch(
														{
															priority:
																(e.target.value as ProjectSearch["priority"]) ||
																undefined,
														},
														true,
													)
												}
											>
												<option value="">All priorities</option>
												{["low", "medium", "high", "urgent"].map((p) => (
													<option key={p} value={p}>
														{p}
													</option>
												))}
											</select>
										)}
									</Field>
									{(search.q || search.owner || search.priority) && (
										<Button
											className="btn-ghost btn-sm"
											onClick={() =>
												patch(
													{
														q: undefined,
														owner: undefined,
														priority: undefined,
													},
													true,
												)
											}
										>
											Clear filters
										</Button>
									)}
									<span className="text-sm text-base-content/65">
										{tasks.length} of {allTasks.length} tasks
									</span>
								</fieldset>
								{moveError && <Notice tone="error">{moveError}</Notice>}
								<TabPanel id="project-task-view" value={taskView}>
									<TaskViews
										tasks={tasks}
										members={members}
										columns={board.columns}
										view={taskView}
										canEdit={canEdit}
										busy={moving}
										onOpen={(value) => {
											opener.current =
												document.activeElement instanceof HTMLElement
													? document.activeElement
													: null;
											patch({
												projectId: project.id,
												boardId: board.id,
												sourceKind: "task",
												sourceId: value.id,
												revision: undefined,
											});
										}}
										onEdit={(value) => setTaskDraft({ ...value })}
										onMove={(value, column) => void moveTask(value, column)}
									/>
									{!tasks.length && (
										<Empty
											title={
												allTasks.length
													? "No tasks match these filters"
													: "No tasks yet"
											}
											body={
												allTasks.length
													? "Adjust the filters to see more work."
													: "Add a task to start this board."
											}
										/>
									)}
								</TabPanel>
							</>
						) : (
							<Empty
								title="Board unavailable"
								body="Select another board or create one for this project."
							/>
						)}
						<ProjectDiscussion
							key={project.id}
							projectId={project.id}
							members={members}
							boards={boards}
							currentUser={workspace.currentUser}
							canEdit={canEdit}
							canConvert={["admin", "manager"].includes(
								workspace.currentUser.role,
							)}
						/>
					</>
				) : (
					<Empty
						title={
							workspace.projects.length
								? "Project unavailable"
								: "No projects yet"
						}
						body={
							workspace.projects.length
								? "Select another project or clear the project status filter."
								: "Create a project to organize your work."
						}
					/>
				)}
			</section>
			{task && (
				<TaskDetails
					key={task.id}
					task={task}
					members={members}
					columns={board?.columns ?? []}
					currentUser={workspace.currentUser}
					canEdit={canEdit}
					canReadReports={canReadReports}
					projectName={project?.name ?? "Project"}
					boardName={board?.name ?? "Board"}
					onClose={closeTask}
					onSave={persistTask}
				/>
			)}
			{canEdit && editorProject && (
				<ProjectEditor
					project={editorProject}
					members={members}
					customers={workspace.customers}
					onReload={getProject}
					onClose={() => {
						setProjectDraft(null);
						if (search.create) patch({ create: undefined }, true);
					}}
					onSave={async (value) => {
						const result = await saveProject(value);
						await refresh();
						setProjectDraft(null);
						patch({
							create: undefined,
							...(value.id
								? {}
								: {
										projectId: result.project.id,
										status: undefined,
										boardId: undefined,
										sourceKind: undefined,
										sourceId: undefined,
										revision: undefined,
									}),
						});
						return result;
					}}
				/>
			)}
			{canEdit && boardDraft && (
				<BoardEditor
					key={`${boardDraft.id}:${boardDraft.projectId}`}
					board={boardDraft}
					onReload={getBoard}
					onClose={() => setBoardDraft(null)}
					onSave={async (value) => {
						const result = await saveBoard(value);
						await refresh();
						setBoardDraft(null);
						patch({
							projectId: value.projectId,
							boardId: result.board.id,
							...(value.id
								? {}
								: {
										sourceKind: undefined,
										sourceId: undefined,
										revision: undefined,
									}),
						});
						return result;
					}}
				/>
			)}
			{canEdit && taskDraft && (
				<TaskEditor
					task={taskDraft}
					members={members}
					columns={board?.columns ?? []}
					onReload={getTask}
					onClose={() => setTaskDraft(null)}
					onSave={async (value) => {
						const result = await persistTask(value);
						setTaskDraft(null);
						return result;
					}}
				/>
			)}
		</div>
	);
}
