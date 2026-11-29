import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import ActionIcon from "../ActionIcon";
import {
	getReport,
	getReportReviewContext,
	listReports,
	type Member,
	type Project,
	type Report,
	saveReport,
	type Task,
} from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { useSourceAnchor } from "../SourceLink";
import { ContextPanel } from "../ui/ContextPanel";
import { Button, Field } from "../ui/controls";
import { Empty, Loading, Notice } from "../ui/feedback";
import ReportBody, { safeReportUrl } from "./Body";
import type { ReportDraft } from "./draft";
import ReportEditor from "./Editor";
import ReportList from "./List";
import ReportReviews, { reviewContextKey } from "./Reviews";
import { type ReportSearch, reportSearch } from "./search";
import "./reports.css";

type Props = {
	canEdit: boolean;
	currentUser: Member;
	members: Member[];
	projects: Project[];
	tasks: Task[];
};
const PAGE_SIZE = 20;
const detailKey = (id: string, revision: number, member: Member) =>
	["report", id, revision, member.id, member.role] as const;
function editorKey(search: ReportSearch) {
	return JSON.stringify([
		search.sourceKind,
		search.sourceId,
		search.revision,
		search.create,
		search.edit,
	]);
}
function currentEditorKey() {
	return window.location.pathname === "/reports"
		? editorKey(
				reportSearch(
					Object.fromEntries(new URL(window.location.href).searchParams),
				),
			)
		: "";
}
function timestamp(value: bigint) {
	const date = new Date(Number(value) * 1000);
	return !value || Number.isNaN(date.getTime())
		? "Time unavailable"
		: new Intl.DateTimeFormat(undefined, {
				dateStyle: "medium",
				timeStyle: "short",
			}).format(date);
}

export default function ReportWorkspace(props: Props) {
	const { canEdit, currentUser, members, projects, tasks } = props;
	const search = useSearch({ from: "/reports" });
	const navigate = useNavigate({ from: "/reports" });
	const cache = useQueryClient();
	const alive = useRef(true);
	const opener = useRef<HTMLElement | null>(null);
	const filter = useRef<HTMLInputElement>(null);
	const [notice, setNotice] = useState("");
	const [editorBusy, setEditorBusy] = useState(false);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const patch = (value: Partial<ReportSearch>, replace = false) =>
		navigate({
			search: (previous) => ({ ...previous, ...value }),
			replace,
			resetScroll: false,
		});
	const id = search.sourceKind === "report" ? (search.sourceId ?? "") : "";
	const revision = search.revision ?? 0;
	const requested = Boolean(search.sourceKind || search.sourceId);
	const list = useQuery({
		queryKey: [
			"reports",
			currentUser.id,
			currentUser.role,
			search.q,
			search.status,
			search.projectId,
			search.groupBy,
			search.offset,
		],
		queryFn: () =>
			listReports({
				query: search.q ?? "",
				status: search.status ?? "",
				projectId: search.projectId,
				groupBy: search.groupBy,
				offset: search.offset ?? 0,
				pageSize: PAGE_SIZE,
			}),
		retry: false,
	});
	const detail = useQuery({
		queryKey: detailKey(id, revision, currentUser),
		queryFn: () => getReport(id, revision),
		enabled: !!id,
		retry: false,
		placeholderData: (previous, previousQuery) =>
			previousQuery?.queryKey[1] === id &&
			previousQuery.queryKey[2] === revision &&
			previousQuery.queryKey[3] === currentUser.id
				? previous
				: undefined,
	});
	const report =
		detail.data?.id === id && (!revision || detail.data.revision === revision)
			? detail.data
			: undefined;
	// Keep the same review controllers mounted while another exact revision loads.
	// This record is controller context only: its body is never used as a placeholder.
	const reviewScope = `${id}:${currentUser.id}`;
	const reviewContext = useRef<{ scope: string; report?: Report }>({
		scope: reviewScope,
	});
	if (reviewContext.current.scope !== reviewScope)
		reviewContext.current = { scope: reviewScope };
	if (report) reviewContext.current.report = report;
	const reviewReport = report ?? reviewContext.current.report;
	useSourceAnchor(report);
	const context = useQuery({
		queryKey: reviewContextKey(
			id,
			report?.revision ?? revision,
			currentUser,
			canEdit,
		),
		queryFn: () => getReportReviewContext(id, report?.revision ?? revision),
		enabled: Boolean(report),
		retry: false,
	});
	const currentRevision = Boolean(
		report &&
			!context.isError &&
			context.data?.latestRevision === report.revision &&
			context.data.reportRevision === report.revision,
	);
	const wantsEditor = Boolean(search.create || search.edit);
	const needsSeed =
		(search.edit === "report" && !search.create) || search.create === "edition";
	const activeEditor = editorKey(search);
	const authorizedEditor = useRef({ key: "", allowed: false });
	if (authorizedEditor.current.key !== activeEditor)
		authorizedEditor.current = { key: activeEditor, allowed: false };
	if (
		wantsEditor &&
		canEdit &&
		(!needsSeed || (currentRevision && !detail.isError))
	)
		authorizedEditor.current.allowed = true;
	const editorOpen =
		wantsEditor &&
		authorizedEditor.current.allowed &&
		(!needsSeed || Boolean(report));
	const hasFilters = Boolean(search.q || search.status || search.projectId);
	async function close() {
		const selectedId = id;
		await patch({
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
			edit: undefined,
		});
		requestAnimationFrame(() => {
			const row = Array.from(
				document.querySelectorAll<HTMLButtonElement>("button[data-report-id]"),
			).find((node) => node.dataset.reportId === selectedId);
			(opener.current?.isConnected
				? opener.current
				: (row ?? filter.current)
			)?.focus({ preventScroll: true });
		});
	}
	function open(record: Report) {
		opener.current =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		setNotice("");
		void patch({
			sourceKind: "report",
			sourceId: record.id,
			revision: undefined,
			create: undefined,
			edit: undefined,
		});
	}
	async function refresh() {
		await Promise.allSettled([
			...(id ? [detail.refetch()] : []),
			cache.invalidateQueries({ queryKey: ["report-review-context", id] }),
			cache.invalidateQueries({ queryKey: ["report-reviews", id] }),
			cache.invalidateQueries({ queryKey: ["workspace"] }),
		]);
	}
	function cacheReport(saved: Report) {
		cache.setQueryData(detailKey(saved.id, 0, currentUser), saved);
		cache.setQueryData(detailKey(saved.id, saved.revision, currentUser), saved);
	}
	async function persist(draft: ReportDraft) {
		const identity = sessionIdentity();
		const saved = await saveReport(draft, draft.revision);
		requireCurrentSession(identity);
		if (alive.current) cacheReport(saved);
		return saved;
	}
	async function finish(saved: Report, committed: boolean) {
		const identity = sessionIdentity();
		if (!alive.current || currentEditorKey() !== activeEditor) return;
		cacheReport(saved);
		await Promise.allSettled([
			cache.invalidateQueries({ queryKey: ["reports"] }),
			cache.invalidateQueries({
				queryKey: ["report-review-context", saved.id],
			}),
			cache.invalidateQueries({ queryKey: ["report-reviews", saved.id] }),
			cache.invalidateQueries({ queryKey: ["workspace"] }),
		]);
		requireCurrentSession(identity);
		if (!alive.current || currentEditorKey() !== activeEditor) return;
		setNotice(
			committed
				? "Report saved."
				: "Latest report loaded. The previous draft was discarded.",
		);
		await navigate({
			search: (previous) => {
				const next = reportSearch(previous);
				if (committed) {
					if (
						next.q &&
						!`${saved.title} ${saved.summary} ${saved.topic} ${saved.period}`
							.toLowerCase()
							.includes(next.q.trim().toLowerCase())
					)
						next.q = undefined;
					if (next.status && next.status !== saved.status)
						next.status = undefined;
					if (next.projectId && next.projectId !== saved.projectId)
						next.projectId = undefined;
				}
				return {
					...next,
					sourceKind: "report",
					sourceId: saved.id,
					revision: undefined,
					create: undefined,
					edit: undefined,
					offset: committed ? undefined : next.offset,
				};
			},
			replace: true,
			resetScroll: false,
		});
	}
	const editorNotice =
		wantsEditor && !editorOpen && !(needsSeed && detail.isPending && id) ? (
			<Notice tone="warning">
				<span>
					{!canEdit
						? "Your role cannot create or edit reports."
						: "Open the latest available report revision before editing or creating an edition."}
				</span>
				<Button
					className="btn-sm"
					onClick={() =>
						void patch({ create: undefined, edit: undefined }, true)
					}
				>
					Dismiss editor request
				</Button>
			</Notice>
		) : null;
	const historical =
		report && context.data && context.data.latestRevision > report.revision;
	return (
		<div className="report-workspace">
			<div className="flex flex-wrap items-start justify-between gap-3 mb-4">
				<p className="text-sm text-base-content/65">
					Research, findings and recurring editions.
				</p>
				{canEdit && (
					<Button
						className="btn-primary btn-sm"
						onClick={() => {
							setNotice("");
							void patch({ create: "report", edit: undefined });
						}}
					>
						New report
					</Button>
				)}
			</div>
			{notice && <Notice tone="success">{notice}</Notice>}
			{!requested && editorNotice}
			<fieldset className="report-toolbar" aria-label="Filter reports">
				<Field label="Search reports">
					{(control) => (
						<input
							{...control}
							ref={filter}
							type="search"
							className="input input-bordered w-full"
							placeholder="Title, summary, topic or period"
							value={search.q ?? ""}
							maxLength={200}
							onChange={(event) =>
								void patch(
									{ q: event.target.value || undefined, offset: undefined },
									true,
								)
							}
						/>
					)}
				</Field>
				<Field label="Status">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={search.status ?? ""}
							onChange={(event) =>
								void patch(
									{
										status:
											(event.target.value as ReportSearch["status"]) ||
											undefined,
										offset: undefined,
									},
									true,
								)
							}
						>
							<option value="">All statuses</option>
							<option value="draft">Draft</option>
							<option value="published">Published</option>
						</select>
					)}
				</Field>
				<Field label="Project">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={search.projectId ?? ""}
							onChange={(event) =>
								void patch(
									{
										projectId: event.target.value || undefined,
										offset: undefined,
									},
									true,
								)
							}
						>
							<option value="">All projects</option>
							{search.projectId &&
								!projects.some(
									(project) => project.id === search.projectId,
								) && (
									<option value={search.projectId}>Unavailable project</option>
								)}
							{projects.map((project) => (
								<option key={project.id} value={project.id}>
									{project.name}
								</option>
							))}
						</select>
					)}
				</Field>
				<Field label="Group reports">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={search.groupBy ?? ""}
							onChange={(event) =>
								void patch(
									{
										groupBy:
											(event.target.value as ReportSearch["groupBy"]) ||
											undefined,
										offset: undefined,
									},
									true,
								)
							}
						>
							<option value="">Recent first</option>
							<option value="topic">Topic</option>
							<option value="period">Reporting period</option>
						</select>
					)}
				</Field>
			</fieldset>
			{hasFilters && (
				<Button
					className="btn-ghost btn-sm mb-3"
					onClick={() =>
						void patch(
							{
								q: undefined,
								status: undefined,
								projectId: undefined,
								offset: undefined,
							},
							true,
						)
					}
				>
					Clear filters
				</Button>
			)}
			<div
				className={`report-workspace-layout ${requested ? "has-report-detail" : ""}`}
			>
				<section aria-label="Report library" className="min-w-0">
					{list.isPending ? (
						<Loading label="Loading reports" />
					) : list.isError ? (
						<Notice>
							{list.error.message}{" "}
							<Button
								className="btn-sm"
								disabled={list.isFetching}
								onClick={() => void list.refetch()}
							>
								Retry reports
							</Button>
						</Notice>
					) : (
						<>
							{!list.data.reports.length && (
								<Empty
									title={
										search.offset
											? "No reports on this page"
											: hasFilters
												? "No reports match these filters"
												: "No reports yet"
									}
									body={
										search.offset
											? "Return to the first page to see the available reports."
											: hasFilters
												? "Try another search or clear the filters."
												: "Create a report to capture research and sources."
									}
									action={search.offset ? "First page" : undefined}
									onClick={() => void patch({ offset: undefined })}
								/>
							)}
							<ReportList
								reports={list.data.reports}
								selectedId={id}
								offset={search.offset ?? 0}
								total={list.data.totalCount}
								nextOffset={list.data.nextOffset}
								groupBy={search.groupBy}
								onOpen={open}
								onPage={(offset) => void patch({ offset: offset || undefined })}
								busy={list.isFetching}
							/>
						</>
					)}
				</section>
				{requested && (
					<ContextPanel
						label={report?.title || "Report details"}
						deferMode={editorOpen}
						busy={editorBusy}
						onClose={() => void close()}
					>
						<article
							className="report-reader"
							id={report ? `source-report-${report.id}` : undefined}
						>
							{!id ? (
								<Notice>
									This link does not identify an available report.{" "}
									<Button className="btn-sm" onClick={() => void close()}>
										Clear report link
									</Button>
								</Notice>
							) : detail.isPending ? (
								<Loading label="Loading report" />
							) : !report ? (
								<Notice>
									{detail.error?.message || "Report not found or unavailable."}{" "}
									<Button className="btn-sm" onClick={() => void close()}>
										Clear report link
									</Button>
								</Notice>
							) : (
								<>
									<header className="report-reader-header">
										<div>
											<p className="text-sm text-base-content/65">
												{report.kind === "competitor_review"
													? "Competitor review"
													: "Research"}{" "}
												· Revision {report.revision}
											</p>
											<h2>{report.title}</h2>
										</div>
										<Button
											className="btn-ghost btn-square btn-sm"
											aria-label="Close report details"
											onClick={() => void close()}
										>
											<ActionIcon name="close" />
										</Button>
									</header>
									{editorNotice}
									{detail.isError && (
										<Notice>
											{detail.error.message} The last read revision is shown.
										</Notice>
									)}
									{historical && (
										<Notice tone="info">
											Earlier revision {report.revision} is shown. The latest
											revision is {context.data?.latestRevision}.
										</Notice>
									)}
									{context.isError && (
										<Notice>
											{context.error.message}{" "}
											<Button
												className="btn-sm"
												disabled={context.isFetching}
												onClick={() => void context.refetch()}
											>
												Retry report context
											</Button>
										</Notice>
									)}
									<div className="flex flex-wrap gap-2 my-4">
										<Button
											className="btn-ghost btn-sm"
											disabled={detail.isFetching}
											onClick={() => void refresh()}
										>
											Refresh report
										</Button>
										{(revision > 0 || historical) && (
											<Button
												className="btn-outline btn-sm"
												onClick={() =>
													void patch({
														revision: undefined,
														create: undefined,
														edit: undefined,
													})
												}
											>
												View latest revision
											</Button>
										)}
										{canEdit && currentRevision && !detail.isError && (
											<>
												<Button
													className="btn-outline btn-sm"
													onClick={() =>
														void patch({ edit: "report", create: undefined })
													}
												>
													Edit report
												</Button>
												<Button
													className="btn-ghost btn-sm"
													onClick={() =>
														void patch({ create: "edition", edit: undefined })
													}
												>
													New edition
												</Button>
											</>
										)}
									</div>
									<dl className="report-facts">
										<div>
											<dt>Status</dt>
											<dd>{report.status}</dd>
										</div>
										<div>
											<dt>Topic</dt>
											<dd>{report.topic || "No topic"}</dd>
										</div>
										<div>
											<dt>Reporting period</dt>
											<dd>{report.period || "No reporting period"}</dd>
										</div>
										<div>
											<dt>Author</dt>
											<dd>
												{report.authorName ||
													members.find(
														(member) => member.id === report.authorId,
													)?.name ||
													"Office member"}
											</dd>
										</div>
										<div>
											<dt>Updated</dt>
											<dd>
												{timestamp(report.updatedAt)}
												{report.updatedBy ? ` · ${report.updatedBy}` : ""}
											</dd>
										</div>
										{report.projectId && (
											<div>
												<dt>Project</dt>
												<dd>
													<Link
														to="/projects"
														search={{
															sourceKind: "project",
															sourceId: report.projectId,
														}}
														className="link"
													>
														{projects.find(
															(project) => project.id === report.projectId,
														)?.name || "Related project"}
													</Link>
												</dd>
											</div>
										)}
										{report.taskId && (
											<div>
												<dt>Task</dt>
												<dd>
													<Link
														to="/projects"
														search={{
															sourceKind: "task",
															sourceId: report.taskId,
														}}
														className="link"
													>
														{tasks.find((task) => task.id === report.taskId)
															?.title || "Related task"}
													</Link>
												</dd>
											</div>
										)}
									</dl>
									{report.summary && (
										<p className="report-summary">{report.summary}</p>
									)}
									<ReportBody body={report.body} />
									<section className="mt-5" aria-label="Report sources">
										<h3 className="font-semibold">Sources</h3>
										{report.sources.length ? (
											<ul>
												{report.sources.map((source) => (
													<li key={`${source.title}:${source.url}`}>
														<a
															href={safeReportUrl(source.url) ?? undefined}
															target="_blank"
															rel="noreferrer"
															className="link break-all"
														>
															{source.title}
														</a>
													</li>
												))}
											</ul>
										) : (
											<p className="text-sm text-base-content/65">
												No sources recorded.
											</p>
										)}
									</section>
								</>
							)}
							{reviewReport && (
								<ReportReviews
									key={reviewScope}
									report={reviewReport}
									members={members}
									currentUser={currentUser}
									canEdit={canEdit}
									bodyReady={Boolean(report) && !detail.isPending}
									readFailed={detail.isError}
								/>
							)}
						</article>
					</ContextPanel>
				)}
			</div>
			{editorOpen && (
				<ReportEditor
					key={activeEditor}
					initial={!search.create ? report : undefined}
					edition={search.create === "edition" ? report : undefined}
					currentUser={currentUser}
					projects={projects}
					tasks={tasks}
					canEdit={canEdit}
					onSave={persist}
					onSaved={(saved) => finish(saved, true)}
					onReload={(saved) => finish(saved, false)}
					onClose={() =>
						void patch({ create: undefined, edit: undefined }, true)
					}
					onBusyChange={setEditorBusy}
				/>
			)}
		</div>
	);
}
