import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { type ScheduledPost, savePost, type Workspace } from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { useSourceAnchor } from "../SourceLink";
import { ContextPanel } from "../ui/ContextPanel";
import { Button, Field } from "../ui/controls";
import { Empty, Notice } from "../ui/feedback";
import { TabPanel, Tabs } from "../ui/Tabs";
import Channels from "./Channels";
import SocialDetails from "./Details";
import PostEditor from "./Editor";
import Queue from "./Queue";
import { matchesPostSearch, postGroups } from "./queue";
import { type SocialSearch, socialSearch } from "./search";
import { resolveSchedulingZone } from "./time";
import "./social.css";

function editorKey(search: SocialSearch) {
	return JSON.stringify([
		search.sourceKind,
		search.sourceId,
		search.revision,
		search.create,
		search.edit,
	]);
}
function currentEditorKey() {
	return window.location.pathname === "/social"
		? editorKey(
				socialSearch(
					Object.fromEntries(new URL(window.location.href).searchParams),
				),
			)
		: "";
}

/** URL selectors own navigation; the mounted editor owns its unsaved draft. */
export default function SocialWorkspace({
	workspace,
	canEdit,
	readError,
}: {
	workspace: Workspace;
	canEdit: boolean;
	readError?: string;
}) {
	const search = useSearch({ from: "/social" });
	const navigate = useNavigate({ from: "/social" });
	const cache = useQueryClient();
	const alive = useRef(true);
	const filter = useRef<HTMLInputElement>(null);
	const opener = useRef<HTMLElement | null>(null);
	const [notice, setNotice] = useState("");
	const [editorBusy, setEditorBusy] = useState(false);
	const [reloadVersion, setReloadVersion] = useState(0);
	const reloadSeed = useRef<{ key: string; post: ScheduledPost } | undefined>(
		undefined,
	);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const patch = (value: Partial<SocialSearch>, replace = false) =>
		navigate({
			search: (previous) => ({ ...previous, ...value }),
			replace,
			resetScroll: false,
		});
	const selectedPost =
		search.sourceKind === "post"
			? workspace.posts.find((post) => post.id === search.sourceId)
			: undefined;
	const connection =
		search.sourceKind === "connection"
			? workspace.connections.find((item) => item.id === search.sourceId)
			: undefined;
	const requested = Boolean(search.sourceKind || search.sourceId);
	const zone = resolveSchedulingZone(workspace.settings.timezone);
	const writable = canEdit && !readError;
	const activeEditor = editorKey(search);
	// A reload receipt belongs only to this mounted editor context. Crossing a
	// URL/history boundary discards it before a different editor can initialize.
	if (reloadSeed.current?.key !== activeEditor) reloadSeed.current = undefined;
	const wantsEditor = Boolean(search.create || search.edit);
	const usablePost = Boolean(
		selectedPost &&
			(!search.revision || search.revision === selectedPost.revision),
	);
	const authorized = useRef("");
	if (!wantsEditor || authorized.current !== activeEditor) {
		authorized.current =
			wantsEditor && writable && (search.create || usablePost)
				? activeEditor
				: "";
	}
	const editorOpen = wantsEditor && authorized.current === activeEditor;
	const visible = workspace.posts.filter((post) =>
		matchesPostSearch(post, search, workspace),
	);
	const groups = postGroups(visible, {
		...workspace,
		zone,
		view: search.view || "queue",
		locale: navigator.language,
	});
	useSourceAnchor(selectedPost || connection);

	function rememberOpener() {
		opener.current =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
	}
	function open(post: ScheduledPost, edit = false) {
		rememberOpener();
		setNotice("");
		reloadSeed.current = undefined;
		void patch({
			sourceKind: "post",
			sourceId: post.id,
			revision: undefined,
			create: undefined,
			edit: edit ? "post" : undefined,
		});
	}
	async function close() {
		await patch({
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
			create: undefined,
			edit: undefined,
		});
		requestAnimationFrame(() =>
			(opener.current?.isConnected ? opener.current : filter.current)?.focus(),
		);
	}
	function compose(channelId?: string) {
		rememberOpener();
		setNotice("");
		reloadSeed.current = undefined;
		void patch({
			create: "post",
			edit: undefined,
			...(channelId ? { connectionId: channelId } : {}),
		});
	}
	async function persist(draft: ScheduledPost) {
		const identity = sessionIdentity();
		if (!writable) throw new Error(readError || "Your role cannot save posts.");
		const response = await savePost(draft);
		requireCurrentSession(identity);
		// A confirmed retry may keep newer local fields in the editor. Refresh the
		// shared queue even when that editor deliberately does not navigate away.
		await cache.invalidateQueries({ queryKey: ["workspace"] });
		requireCurrentSession(identity);
		return response.post;
	}
	async function finish(saved: ScheduledPost) {
		const identity = sessionIdentity();
		if (!alive.current || currentEditorKey() !== activeEditor) return;
		await cache.invalidateQueries({ queryKey: ["workspace"] });
		requireCurrentSession(identity);
		if (!alive.current || currentEditorKey() !== activeEditor) return;
		setNotice("Post saved. This is a queue record; nothing was published.");
		await navigate({
			search: (previous) => {
				const next = socialSearch(previous);
				if (next.status && next.status !== saved.status)
					next.status = undefined;
				if (next.connectionId && next.connectionId !== saved.connectionId)
					next.connectionId = undefined;
				if (next.q && !matchesPostSearch(saved, { q: next.q }, workspace))
					next.q = undefined;
				return {
					...next,
					sourceKind: "post",
					sourceId: saved.id,
					revision: undefined,
					create: undefined,
					edit: undefined,
				};
			},
			replace: true,
			resetScroll: false,
		});
	}
	async function reload(saved: ScheduledPost) {
		const identity = sessionIdentity();
		if (!alive.current || currentEditorKey() !== activeEditor) return;
		await cache.invalidateQueries({ queryKey: ["workspace"] });
		requireCurrentSession(identity);
		if (!alive.current || currentEditorKey() !== activeEditor) return;
		reloadSeed.current = { key: activeEditor, post: saved };
		setReloadVersion((value) => value + 1);
	}
	const editorNotice =
		wantsEditor && !editorOpen ? (
			<Notice tone="warning">
				<span>
					{!writable
						? readError || "Your role cannot create or edit posts."
						: "Open an available current post before editing."}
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
	const status = search.status || "all";
	return (
		<div className="social-workspace">
			<div className="flex flex-wrap items-start justify-between gap-3 mb-4">
				<p className="text-sm text-base-content/65">
					Planning only. Review content and schedule in {zone.timeZone}. Nothing
					here is published.
				</p>
				{writable && workspace.connections.length > 0 && (
					<Button className="btn-primary btn-sm" onClick={() => compose()}>
						Compose post
					</Button>
				)}
			</div>
			{notice && <Notice tone="success">{notice}</Notice>}
			{readError && (
				<Notice>
					{readError} The last read workspace is shown. Saving is disabled until
					it can be refreshed.
				</Notice>
			)}
			{zone.fallback && (
				<Notice tone="warning">
					The workspace timezone is unavailable. Times use UTC until Settings
					has a valid timezone.
				</Notice>
			)}
			{!requested && editorNotice}
			<div
				className={`social-workspace-layout${requested ? " has-social-detail" : ""}`}
			>
				<div className="social-primary">
					<Channels
						connections={workspace.connections}
						selectedId={connection?.id}
						onOpen={(item) => {
							rememberOpener();
							void patch({
								sourceKind: "connection",
								sourceId: item.id,
								revision: undefined,
								create: undefined,
								edit: undefined,
							});
						}}
					/>
					<section aria-label="Post planning">
						<Tabs
							id="social-view"
							label="Social views"
							value={search.view || "queue"}
							items={[
								{ value: "queue", label: "Queue" },
								{ value: "schedule", label: "Schedule" },
							]}
							onValueChange={(view) =>
								void patch({
									view: view === "schedule" ? "schedule" : undefined,
								})
							}
						/>
						<fieldset className="social-toolbar" aria-label="Filter posts">
							<Field label="Search posts">
								{(control) => (
									<input
										{...control}
										ref={filter}
										className="input input-bordered w-full"
										type="search"
										value={search.q || ""}
										maxLength={200}
										placeholder="Content, channel or saved by"
										onChange={(event) =>
											void patch({ q: event.target.value || undefined }, true)
										}
									/>
								)}
							</Field>
							<Field label="Channel filter">
								{(control) => (
									<select
										{...control}
										className="select select-bordered w-full"
										value={search.connectionId || ""}
										onChange={(event) =>
											void patch(
												{ connectionId: event.target.value || undefined },
												true,
											)
										}
									>
										<option value="">All channels</option>
										{search.connectionId &&
											!workspace.connections.some(
												(item) => item.id === search.connectionId,
											) && (
												<option value={search.connectionId}>
													Channel unavailable
												</option>
											)}
										{workspace.connections.map((item) => (
											<option key={item.id} value={item.id}>
												{item.name}
											</option>
										))}
									</select>
								)}
							</Field>
						</fieldset>
						<Tabs
							id="social-status"
							label="Social queue filters"
							value={status}
							items={["all", "draft", "queued", "needs_review"].map(
								(value) => ({ value, label: value.replaceAll("_", " ") }),
							)}
							onValueChange={(value) =>
								void patch({
									status:
										value === "all"
											? undefined
											: (value as SocialSearch["status"]),
								})
							}
						/>
						{(search.q || search.status || search.connectionId) && (
							<Button
								className="btn-ghost btn-sm my-2"
								onClick={() =>
									void patch(
										{
											q: undefined,
											status: undefined,
											connectionId: undefined,
										},
										true,
									)
								}
							>
								Clear filters
							</Button>
						)}
						<TabPanel id="social-view" value={search.view || "queue"}>
							<TabPanel id="social-status" value={status}>
								{!visible.length && (
									<Empty
										title={
											workspace.posts.length
												? "No posts match these filters"
												: "No posts yet"
										}
										body={
											workspace.connections.length
												? "Compose a post or adjust the filters to plan content."
												: "No social channels are available. Account connection is not available yet."
										}
									/>
								)}
								<Queue
									groups={groups}
									selectedId={selectedPost?.id}
									canEdit={writable}
									onOpen={(post) => open(post)}
									onEdit={(post) => open(post, true)}
								/>
							</TabPanel>
						</TabPanel>
					</section>
				</div>
				{requested && (
					<ContextPanel
						label={connection?.name || "Post details"}
						busy={editorBusy}
						deferMode={editorOpen}
						onClose={() => void close()}
					>
						<SocialDetails
							post={selectedPost}
							connection={connection}
							workspace={workspace}
							zone={zone}
							revision={search.revision}
							canEdit={writable && (!selectedPost || usablePost)}
							onClose={() => void close()}
							onEdit={() => selectedPost && open(selectedPost, true)}
							onCompose={() => compose(connection?.id)}
							onFilter={() =>
								void patch({
									connectionId: connection?.id,
									sourceKind: undefined,
									sourceId: undefined,
									revision: undefined,
								})
							}
						/>
						{editorNotice}
					</ContextPanel>
				)}
			</div>
			{editorOpen && (
				<PostEditor
					key={`${activeEditor}:${reloadVersion}`}
					initial={
						reloadSeed.current?.post ||
						(!search.create ? selectedPost : undefined)
					}
					connectionId={search.connectionId}
					workspace={workspace}
					canEdit={canEdit}
					readError={readError}
					onSave={persist}
					onSaved={finish}
					onReload={reload}
					onClose={() =>
						void patch({ create: undefined, edit: undefined }, true)
					}
					onBusyChange={setEditorBusy}
					onRefresh={() => cache.invalidateQueries({ queryKey: ["workspace"] })}
				/>
			)}
		</div>
	);
}
