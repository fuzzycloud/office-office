import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { listActivity, type Workspace } from "../api";
import { needsAttention, useInbox } from "../notifications/inbox";
import SourceLink from "../SourceLink";
import { Button } from "../ui/controls";
import { Loading, Notice } from "../ui/feedback";
import type { SectionId } from "../workspace/navigation";
import "./home.css";

export default function Home({
	workspace,
	canView,
}: {
	workspace: Workspace;
	canView: (id: SectionId) => boolean;
}) {
	const inbox = useInbox(workspace.currentUser.id);
	const attention = inbox.data?.filter(
		(item) =>
			item.recipientId === workspace.currentUser.id && needsAttention(item),
	);
	const tasks = workspace.tasks.filter(
		(task) => task.assigneeId === workspace.currentUser.id,
	);
	const projects = workspace.projects.filter(
		(project) => project.status === "active",
	);
	const activity = useQuery({
		queryKey: [
			"activity",
			"home",
			workspace.currentUser.id,
			workspace.currentUser.role,
		],
		queryFn: () => listActivity(0, 5),
		retry: false,
		refetchInterval: 20_000,
	});
	return (
		<div className="home-workspace">
			<p className="home-intro">
				Your requests, assigned tasks and recent office changes.
			</p>
			<div className="home-grid">
				{canView("notifications") && (
					<section
						className="home-section"
						aria-labelledby="home-attention-title"
					>
						<header className="home-section-header">
							<h2 id="home-attention-title">Needs attention</h2>
							<Link
								to="/notifications"
								search={{ scope: "inbox" }}
								className="link text-sm"
							>
								Open inbox
							</Link>
						</header>
						<p className="home-context">
							Requests awaiting your response. Reading a request leaves it
							unresolved.
						</p>
						{inbox.isPending ? (
							<Loading label="Loading your attention requests" />
						) : inbox.isError ? (
							<Notice>
								<span>Could not load your inbox: {inbox.error.message}</span>
								<Button
									className="btn-ghost btn-sm"
									disabled={inbox.isFetching}
									onClick={() => void inbox.refetch()}
								>
									Retry inbox
								</Button>
							</Notice>
						) : (
							<>
								<p className="home-count">
									{attention?.length ?? 0} need attention
								</p>
								{attention?.length ? (
									<ul className="home-list">
										{attention.map((item) => (
											<li key={item.id} className="home-row">
												<Link
													to="/notifications"
													search={{ notificationId: item.id, scope: "inbox" }}
													aria-label={`Open notification: ${item.title}`}
													className="home-record-link"
												>
													{item.title}
												</Link>
												<p className="home-meta">
													<span>
														{item.status === "claimed"
															? "Claimed"
															: "Pending response"}
													</span>
													<span>
														{workspace.members.find(
															(member) => member.id === item.senderId,
														)?.name || "Office member"}
													</span>
												</p>
											</li>
										))}
									</ul>
								) : (
									<p className="home-empty">No requests need your attention.</p>
								)}
							</>
						)}
					</section>
				)}
				{canView("projects") && (
					<section className="home-section" aria-labelledby="home-tasks-title">
						<header className="home-section-header">
							<h2 id="home-tasks-title">My tasks</h2>
							<Link to="/projects" className="link text-sm">
								Open projects
							</Link>
						</header>
						<p className="home-context">
							Tasks assigned to you, across all board columns.
						</p>
						{tasks.length ? (
							<ul className="home-list">
								{tasks.map((task) => (
									<li key={task.id} className="home-row">
										<Link
											to="/projects"
											search={{
												projectId: task.projectId,
												boardId: task.boardId,
												sourceKind: "task",
												sourceId: task.id,
											}}
											aria-label={`Open task: ${task.title}`}
											className="home-record-link"
										>
											{task.title}
										</Link>
										<p className="home-meta">
											<span>
												{workspace.projects.find(
													(project) => project.id === task.projectId,
												)?.name || "Project"}
											</span>
											<span>{task.column}</span>
											{task.dueDate && <span>Due {task.dueDate}</span>}
										</p>
									</li>
								))}
							</ul>
						) : (
							<p className="home-empty">No tasks are assigned to you.</p>
						)}
					</section>
				)}
				{canView("projects") && (
					<section
						className="home-section"
						aria-labelledby="home-projects-title"
					>
						<header className="home-section-header">
							<h2 id="home-projects-title">Active projects</h2>
						</header>
						{projects.length ? (
							<ul className="home-list">
								{projects.map((project) => (
									<li key={project.id} className="home-row">
										<Link
											to="/projects"
											search={{
												projectId: project.id,
												sourceKind: "project",
												sourceId: project.id,
											}}
											className="home-record-link"
										>
											{project.name}
										</Link>
										{project.summary && (
											<p className="home-context">{project.summary}</p>
										)}
										{project.targetDate && (
											<p className="home-meta">Target {project.targetDate}</p>
										)}
									</li>
								))}
							</ul>
						) : (
							<p className="home-empty">No active projects yet.</p>
						)}
					</section>
				)}
				<section className="home-section" aria-labelledby="home-activity-title">
					<header className="home-section-header">
						<h2 id="home-activity-title">Recent activity</h2>
						{canView("notifications") && (
							<Link
								to="/notifications"
								search={{ scope: "activity" }}
								className="link text-sm"
							>
								Open activity history
							</Link>
						)}
					</header>
					<p className="home-context">
						Recent changes you can access, separate from your requests.
					</p>
					{activity.isPending ? (
						<Loading label="Loading recent office activity" />
					) : activity.isError ? (
						<Notice>
							<span>
								Could not load recent activity: {activity.error.message}
							</span>
							<Button
								className="btn-ghost btn-sm"
								disabled={activity.isFetching}
								onClick={() => void activity.refetch()}
							>
								Retry activity
							</Button>
						</Notice>
					) : activity.data?.entries.length ? (
						<ol className="home-list">
							{activity.data.entries.map((entry) => (
								<li key={entry.id} className="home-row">
									<p className="home-record-title">{entry.summary}</p>
									<p className="home-meta">
										<span>
											{entry.actorName}
											{entry.actorKind === "agent" ? " (AI)" : ""}
										</span>
										<time
											dateTime={new Date(
												Number(entry.occurredAt) * 1000,
											).toISOString()}
										>
											{new Date(
												Number(entry.occurredAt) * 1000,
											).toLocaleString()}
										</time>
									</p>
									{entry.sourceId && (
										<SourceLink
											kind={entry.sourceKind}
											id={entry.sourceId}
											revision={entry.sourceRevision}
										>
											Open related work
										</SourceLink>
									)}
								</li>
							))}
						</ol>
					) : (
						<p className="home-empty">No recent office activity.</p>
					)}
				</section>
			</div>
		</div>
	);
}
