import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
	type FormEvent,
	type ReactNode,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import ActionIcon from "../ActionIcon";
import {
	deleteFile,
	downloadFile,
	listFiles,
	uploadFile,
	type Workspace,
} from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { FileImage } from "../FileImages";
import type { FileRecord } from "../gen/office/v1/office_pb";
import { ContextPanel } from "../ui/ContextPanel";
import { Button, Field } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Empty, Loading, Notice } from "../ui/feedback";
import { TabPanel, Tabs } from "../ui/Tabs";
import { categoryName, errorMessage, fileSize, isImage } from "./format";
import Gallery from "./Gallery";
import type { FileSearch } from "./search";
import "./files.css";

function canDeleteFile(file: FileRecord, workspace: Workspace) {
	return file.module === "profile"
		? file.uploadedBy === workspace.currentUser.id ||
				file.recordId === workspace.currentUser.id ||
				workspace.currentUser.role === "admin"
		: workspace.permissions.includes(`${file.module}:write`);
}

function FileDetails({
	file,
	requestedRevision,
	workspace,
	onClose,
	onDeleted,
	onBusyChange,
	initialConfirmation,
	deferMode,
	uploadNotice,
}: {
	initialConfirmation?: FileRecord;
	deferMode: boolean;
	uploadNotice?: ReactNode;
	file: FileRecord;
	requestedRevision?: number;
	workspace: Workspace;
	onClose: () => void;
	onDeleted: () => void;
	onBusyChange: (busy: boolean) => void;
}) {
	const cache = useQueryClient();
	const [confirmation, setConfirmation] = useState<FileRecord | null>(() =>
		initialConfirmation ? structuredClone(initialConfirmation) : null,
	);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const inFlight = useRef(false);
	const alive = useRef(true);
	const canDelete = canDeleteFile(file, workspace);
	useEffect(() => {
		onBusyChange(busy);
	}, [busy, onBusyChange]);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
			onBusyChange(false);
		};
	}, [onBusyChange]);
	async function run(action: () => Promise<void>) {
		if (inFlight.current) return;
		inFlight.current = true;
		setBusy(true);
		setError("");
		const identity = sessionIdentity(),
			location = window.location.href;
		try {
			await action();
		} catch (cause) {
			if (
				alive.current &&
				identity === sessionIdentity() &&
				location === window.location.href
			)
				setError(errorMessage(cause));
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	async function remove() {
		if (!confirmation) return;
		const identity = sessionIdentity(),
			location = window.location.href;
		const response = await deleteFile(confirmation.id, confirmation.revision);
		if (
			!response.file ||
			response.file.id !== confirmation.id ||
			!response.file.deleted
		)
			throw new Error(
				"The delete response is missing its saved file. Refresh to check whether it was deleted.",
			);
		requireCurrentSession(identity);
		if (
			!alive.current ||
			identity !== sessionIdentity() ||
			location !== window.location.href
		)
			return;
		onDeleted();
		await Promise.all([
			cache.invalidateQueries({ queryKey: ["files"] }),
			cache.invalidateQueries({ queryKey: ["workspace"] }),
		]);
		if (identity === sessionIdentity())
			cache.removeQueries({ queryKey: ["file-preview", confirmation.id] });
	}
	return (
		<ContextPanel
			label={file.name}
			busy={busy}
			deferMode={deferMode}
			onClose={onClose}
		>
			<article className="file-details" aria-label={file.name}>
				{uploadNotice}
				<header className="file-detail-header">
					<div>
						<h2>{file.name}</h2>
						<p className="file-muted">{categoryName(file.module)}</p>
					</div>
					<Button
						className="btn-ghost btn-square btn-sm"
						aria-label="Close"
						disabled={busy}
						onClick={onClose}
					>
						<ActionIcon name="close" />
					</Button>
				</header>
				{requestedRevision && requestedRevision !== file.revision && (
					<Notice tone="warning">
						This link references revision {requestedRevision}; current revision{" "}
						{file.revision} is shown.
					</Notice>
				)}
				{isImage(file) ? (
					<FileImage
						key={`${file.id}-full`}
						id={file.id}
						name={file.name}
						size="full"
					/>
				) : (
					<p className="file-no-preview">
						A preview is not available for this file type. Download it to read
						its contents.
					</p>
				)}
				<dl className="file-metadata">
					<div>
						<dt>Content type</dt>
						<dd>{file.contentType}</dd>
					</div>
					<div>
						<dt>Size</dt>
						<dd>{fileSize(file.sizeBytes)}</dd>
					</div>
					<div>
						<dt>Uploaded by</dt>
						<dd>
							{workspace.members.find((member) => member.id === file.uploadedBy)
								?.name || "Office member"}
						</dd>
					</div>
					<div>
						<dt>Uploaded</dt>
						<dd>
							{file.createdAt
								? new Date(file.createdAt).toLocaleString()
								: "Not recorded"}
						</dd>
					</div>
					<div>
						<dt>Revision</dt>
						<dd>{file.revision}</dd>
					</div>
					{file.module === "projects" && file.recordId && (
						<div>
							<dt>Project</dt>
							<dd>
								<Link
									to="/projects"
									search={{
										projectId: file.recordId,
										sourceKind: "project",
										sourceId: file.recordId,
									}}
								>
									{workspace.projects.find(
										(project) => project.id === file.recordId,
									)?.name || "Open linked project"}
								</Link>
							</dd>
						</div>
					)}
					{file.module === "reports" && file.recordId && (
						<div>
							<dt>Report</dt>
							<dd>
								<Link
									to="/reports"
									search={{ sourceKind: "report", sourceId: file.recordId }}
								>
									Open linked report
								</Link>
							</dd>
						</div>
					)}
					{file.sha256 && (
						<div>
							<dt>Checksum (SHA-256)</dt>
							<dd>{file.sha256}</dd>
						</div>
					)}
				</dl>
				{error && <Notice>{error}</Notice>}
				<div className="file-detail-actions">
					<Button
						className="btn-outline btn-sm"
						disabled={busy}
						onClick={() => void run(() => downloadFile(file.id, file.name))}
					>
						<ActionIcon name="download" />
						Download
					</Button>
					{canDelete && !confirmation && (
						<Button
							className="btn-ghost btn-sm text-error"
							disabled={busy}
							onClick={() => {
								setConfirmation(structuredClone(file));
								setError("");
							}}
						>
							<ActionIcon name="trash" />
							Delete
						</Button>
					)}
				</div>
				{confirmation && (
					<section
						className="file-delete-confirmation"
						aria-label="Confirm file deletion"
					>
						<p>Delete this file from the office? Its history is retained.</p>
						<p className="file-muted">
							{confirmation.name} · Revision {confirmation.revision}. File bytes
							are not promised erased.
						</p>
						<div className="file-detail-actions">
							<Button
								className="btn-error btn-sm"
								busy={busy}
								onClick={() => void run(remove)}
							>
								Confirm delete
							</Button>
							<Button
								className="btn-ghost btn-sm"
								disabled={busy}
								onClick={() => {
									setConfirmation(null);
									setError("");
								}}
							>
								Cancel
							</Button>
						</div>
					</section>
				)}
			</article>
		</ContextPanel>
	);
}

function UploadDialog({
	module,
	recordId,
	configured,
	onClose,
	onUploaded,
	onBusyChange,
}: {
	module: "projects" | "reports";
	recordId: string;
	configured: boolean;
	onClose: () => void;
	onUploaded: (id: string) => void;
	onBusyChange: (busy: boolean) => void;
}) {
	const id = useId();
	const [target] = useState(() => ({ module, recordId }));
	const [file, setFile] = useState<File | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const inFlight = useRef(false),
		alive = useRef(true);
	const cache = useQueryClient();
	useEffect(() => {
		onBusyChange(busy);
	}, [busy, onBusyChange]);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
			onBusyChange(false);
		};
	}, [onBusyChange]);
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!file || inFlight.current || !configured) return;
		inFlight.current = true;
		setBusy(true);
		setError("");
		const identity = sessionIdentity(),
			location = window.location.href;
		try {
			if (file.size > 10 * 1024 * 1024)
				throw new Error("Attachments must be 10 MiB or smaller.");
			const savedId = await uploadFile(file, target.module, target.recordId);
			requireCurrentSession(identity);
			await cache.invalidateQueries({ queryKey: ["files"] });
			if (
				alive.current &&
				identity === sessionIdentity() &&
				location === window.location.href
			)
				onUploaded(savedId);
		} catch (cause) {
			if (
				alive.current &&
				identity === sessionIdentity() &&
				location === window.location.href
			)
				setError(`${errorMessage(cause)} Your selected file is kept.`);
		} finally {
			inFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	return (
		<Dialog labelledBy={`${id}-title`} busy={busy} onClose={onClose}>
			<div className="modal-box file-upload-dialog max-w-xl">
				<header className="file-detail-header">
					<h2 id={`${id}-title`} className="text-xl font-semibold">
						Upload file
					</h2>
					<Button
						className="btn-ghost btn-square btn-sm"
						aria-label="Close upload"
						disabled={busy}
						onClick={onClose}
					>
						<ActionIcon name="close" />
					</Button>
				</header>
				<p className="file-muted">
					Uploads are saved to the{" "}
					{target.module === "projects" ? "project" : "report"} category
					{target.recordId ? " for the selected record" : ""}. Up to 10 MiB per
					file.
				</p>
				{!configured ? (
					<Notice tone="info">
						File storage is not configured yet. An operator must configure
						private storage before uploads are available.
					</Notice>
				) : (
					<form onSubmit={submit} className="grid gap-4">
						<Field
							label={
								target.module === "projects" && target.recordId
									? "Upload to this project"
									: "Upload a file"
							}
						>
							{(control) => (
								<input
									{...control}
									type="file"
									className="file-input file-input-bordered w-full"
									disabled={busy}
									onChange={(event) => setFile(event.target.files?.[0] ?? null)}
								/>
							)}
						</Field>
						{error && <Notice>{error}</Notice>}
						<div className="file-detail-actions">
							<Button className="btn-ghost" disabled={busy} onClick={onClose}>
								Cancel
							</Button>
							<Button
								type="submit"
								className="btn-primary"
								busy={busy}
								disabled={!file}
							>
								Upload file
							</Button>
						</div>
					</form>
				)}
			</div>
		</Dialog>
	);
}

/** Owns metadata/URL selection; authenticated byte transfers stay in the shared client. */
export default function FileWorkspace({ workspace }: { workspace: Workspace }) {
	const search = useSearch({ from: "/files" });
	const navigate = useNavigate({ from: "/files" });
	const id = useId();
	const [busy, setBusy] = useState(false),
		[notice, setNotice] = useState("");
	const [actionError, setActionError] = useState("");
	const [deleteSnapshot, setDeleteSnapshot] = useState<FileRecord | null>(null);
	const downloadInFlight = useRef(false);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const openers = useRef(new Map<string, HTMLButtonElement>());
	const container = useRef<HTMLDivElement>(null);
	const permitted = ["projects", "reports"].filter((module) =>
		workspace.permissions.includes(`${module}:read`),
	);
	const category =
		search.category ??
		(search.view === "gallery" ? "" : (permitted[0] ?? "projects"));
	const gallery = search.view === "gallery";
	const policyKey = [
		workspace.currentUser.id,
		workspace.currentUser.role,
		workspace.permissions.join(","),
	];
	const query = useQuery({
		queryKey: gallery
			? ["files", "gallery", "all", ...policyKey]
			: ["files", category, search.projectId ?? "", ...policyKey],
		queryFn: () =>
			gallery
				? listFiles("")
				: listFiles(
						category,
						category === "projects" ? (search.projectId ?? "") : "",
					),
		retry: false,
	});
	const requested = search.sourceKind === "file";
	const source = useQuery({
		queryKey: ["files", "source", search.sourceId, ...policyKey],
		queryFn: () => listFiles(""),
		enabled: requested && !!search.sourceId,
		retry: false,
	});
	const selected = requested
		? (source.data?.files ?? query.data?.files)?.find(
				(file) => file.id === search.sourceId && !file.deleted,
			)
		: undefined;
	const refresh = () =>
		Promise.all([
			query.refetch(),
			...(requested && search.sourceId ? [source.refetch()] : []),
		]);
	const pendingSource =
		requested && !!search.sourceId && !selected && source.isPending;
	const missingSource =
		requested && !pendingSource && !selected && !source.isError;
	const patch = (value: Partial<FileSearch>, replace = false) =>
		navigate({
			search: (previous) => ({ ...previous, ...value }),
			replace,
			resetScroll: false,
		});
	const editFilters = (value: Partial<FileSearch>) => {
		setNotice("");
		void patch(value, true);
	};
	const uploader = (file: FileRecord) =>
		workspace.members.find((member) => member.id === file.uploadedBy)?.name ||
		"Office member";
	const files = (query.data?.files ?? []).filter((file) => !file.deleted);
	const q = (search.q ?? "").trim().toLocaleLowerCase();
	const shown = files.filter(
		(file) =>
			(!q ||
				`${file.name} ${uploader(file)}`.toLocaleLowerCase().includes(q)) &&
			(!search.projectId || file.recordId === search.projectId),
	);
	const uploadModule =
		category === "reports"
			? "reports"
			: category === "projects"
				? "projects"
				: permitted.find((module) =>
						workspace.permissions.includes(`${module}:write`),
					);
	const canUpload =
		category !== "profile" &&
		!!uploadModule &&
		workspace.permissions.includes(`${uploadModule}:write`);
	const uploadOpen =
		search.upload === "file" &&
		canUpload &&
		!!uploadModule &&
		uploadModule !== "profile";
	const deniedUploadNotice =
		search.upload === "file" && !uploadOpen ? (
			<Notice>
				<span>
					This category does not allow file uploads with your current role.
					Profile pictures are managed in Settings or Team.
				</span>
				<Button
					className="btn-ghost btn-sm"
					onClick={() => void patch({ upload: undefined }, true)}
				>
					Close upload
				</Button>
			</Notice>
		) : undefined;
	const canDelete = (file: FileRecord) => canDeleteFile(file, workspace);
	async function close() {
		const selectedId = search.sourceId;
		await patch({
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
		});
		requestAnimationFrame(() => {
			const opener = selectedId ? openers.current.get(selectedId) : undefined;
			if (opener?.isConnected) opener.focus({ preventScroll: true });
			else
				container.current
					?.querySelector<HTMLInputElement>('input[type="search"]')
					?.focus({ preventScroll: true });
		});
	}
	function open(file: FileRecord, confirmDelete = false) {
		setDeleteSnapshot(confirmDelete ? structuredClone(file) : null);
		setNotice("");
		setActionError("");
		void patch({
			sourceKind: "file",
			sourceId: file.id,
			revision: file.revision,
		});
	}
	async function download(file: FileRecord) {
		if (downloadInFlight.current) return;
		downloadInFlight.current = true;
		setBusy(true);
		setActionError("");
		const identity = sessionIdentity(),
			location = window.location.href;
		try {
			await downloadFile(file.id, file.name);
		} catch (cause) {
			if (
				alive.current &&
				identity === sessionIdentity() &&
				location === window.location.href
			)
				setActionError(errorMessage(cause));
		} finally {
			downloadInFlight.current = false;
			if (alive.current) setBusy(false);
		}
	}
	const upload = () => {
		if (canUpload) void patch({ upload: "file" });
	};
	return (
		<div className="files-workspace" ref={container}>
			<p className="file-intro">
				Project assets, research documents and images shared with your office.
			</p>
			<Tabs
				id={id}
				label="File views"
				value={gallery ? "gallery" : "files"}
				onValueChange={(view) =>
					void patch({ view: view === "gallery" ? "gallery" : undefined })
				}
				items={[
					{ value: "files", label: "Files", disabled: busy },
					{ value: "gallery", label: "Gallery", disabled: busy },
				]}
			/>
			{notice && <Notice tone="success">{notice}</Notice>}
			{actionError && <Notice>{actionError}</Notice>}
			{pendingSource && <Loading label="Loading linked file" />}
			{requested && source.isError && (
				<Notice>
					<span>Could not load the linked file: {source.error.message}</span>
					<Button
						className="btn-ghost btn-sm"
						onClick={() => void source.refetch()}
					>
						Retry linked file
					</Button>
					<Button className="btn-ghost btn-sm" onClick={() => void close()}>
						Clear file link
					</Button>
				</Notice>
			)}
			{missingSource && (
				<Notice>
					<div>
						<p className="font-semibold">File unavailable</p>
						<p>This file could not be found in the records you can access.</p>
					</div>
					<Button className="btn-ghost btn-sm" onClick={() => void close()}>
						Clear file link
					</Button>
				</Notice>
			)}
			<div
				className={`file-workspace-layout ${selected ? "has-file-detail" : ""}`}
			>
				<TabPanel id={id} value={gallery ? "gallery" : "files"}>
					{!gallery && (
						<fieldset
							className="file-toolbar"
							disabled={busy}
							aria-label="Filter files"
						>
							<Field label="Search files">
								{(control) => (
									<input
										{...control}
										type="search"
										maxLength={200}
										className="input input-bordered w-full"
										value={search.q ?? ""}
										placeholder="Filename or uploader"
										onChange={(event) =>
											editFilters({ q: event.target.value || undefined })
										}
									/>
								)}
							</Field>
							<Field label="File category">
								{(control) => (
									<select
										{...control}
										className="select select-bordered w-full"
										value={category}
										onChange={(event) =>
											editFilters({
												category:
													event.target.value === "reports"
														? "reports"
														: event.target.value === "profile"
															? "profile"
															: "projects",
												projectId: undefined,
											})
										}
									>
										{permitted.map((module) => (
											<option key={module} value={module}>
												{categoryName(module)}
											</option>
										))}
										<option value="profile">Profile pictures</option>
									</select>
								)}
							</Field>
							{category === "projects" && (
								<Field label="Project">
									{(control) => (
										<select
											{...control}
											className="select select-bordered w-full"
											value={search.projectId ?? ""}
											onChange={(event) =>
												editFilters({
													projectId: event.target.value || undefined,
												})
											}
										>
											<option value="">All project files</option>
											{workspace.projects.map((project) => (
												<option key={project.id} value={project.id}>
													{project.name}
												</option>
											))}
										</select>
									)}
								</Field>
							)}
							<div className="file-toolbar-actions">
								<Button
									className="btn-ghost btn-sm"
									disabled={query.isFetching}
									onClick={() => void refresh()}
								>
									<ActionIcon name="refresh" />
									Refresh files
								</Button>
								{canUpload &&
									category !== "profile" &&
									query.data?.storageConfigured && (
										<Button className="btn-primary btn-sm" onClick={upload}>
											<ActionIcon name="upload" />
											Upload files
										</Button>
									)}
							</div>
						</fieldset>
					)}
					{query.isPending ? (
						<Loading label={gallery ? "Loading images" : "Loading files"} />
					) : query.isError ? (
						<Notice>
							<span>{query.error.message}</span>
							{gallery && (
								<Button
									className="btn-ghost btn-sm"
									disabled={query.isFetching}
									onClick={() => void refresh()}
								>
									{gallery ? "Refresh images" : "Refresh files"}
								</Button>
							)}
						</Notice>
					) : (
						<>
							{!query.data.storageConfigured && (
								<Notice tone="info">
									File storage is not configured yet. An operator must configure
									private storage before uploads are available.
								</Notice>
							)}
							{gallery ? (
								<Gallery
									workspace={workspace}
									files={files}
									search={search}
									fetching={query.isFetching}
									busy={busy}
									onSearch={editFilters}
									onOpen={open}
									onUpload={upload}
									onRefresh={() => void refresh()}
									openerRef={(key, node) => {
										if (node) openers.current.set(key, node);
										else openers.current.delete(key);
									}}
								/>
							) : (
								<>
									{category === "profile" && (
										<Notice tone="info">
											Manage your profile picture in{" "}
											<Link to="/settings" className="link">
												Settings
											</Link>
											. Administrators manage teammate pictures in{" "}
											<Link to="/team" className="link">
												Team
											</Link>
											.
										</Notice>
									)}
									<p className="file-count">
										{shown.length} {shown.length === 1 ? "file" : "files"}
									</p>
									{shown.length ? (
										<ul className="file-list">
											{shown.map((file) => (
												<li key={file.id} className="file-list-row">
													<div className="file-list-main">
														<button
															ref={(node) => {
																if (node) openers.current.set(file.id, node);
																else openers.current.delete(file.id);
															}}
															type="button"
															className="file-open"
															aria-label={`Open file: ${file.name}`}
															onClick={() => open(file)}
															disabled={busy}
														>
															<strong>{file.name}</strong>
														</button>
														<p className="file-muted">
															{fileSize(file.sizeBytes)} · {uploader(file)}
															{file.module === "projects" && file.recordId
																? ` · ${workspace.projects.find((project) => project.id === file.recordId)?.name || "Linked project"}`
																: ""}
														</p>
													</div>
													<div className="file-row-actions">
														<Button
															className="btn-outline btn-sm"
															disabled={busy}
															onClick={() => void download(file)}
														>
															<ActionIcon name="download" />
															Download
														</Button>
														{canDelete(file) && (
															<Button
																className="btn-ghost btn-sm text-error"
																disabled={busy}
																onClick={() => open(file, true)}
															>
																<ActionIcon name="trash" />
																Delete
															</Button>
														)}
													</div>
												</li>
											))}
										</ul>
									) : (
										<Empty
											title={
												q || search.projectId
													? "No files in this view"
													: "No files here yet"
											}
											body={
												q || search.projectId
													? "Try another search or project."
													: "Upload a document, image or research source to share with your team."
											}
										/>
									)}
								</>
							)}
						</>
					)}
				</TabPanel>
				{selected && (
					<FileDetails
						key={`${selected.id}:${deleteSnapshot?.id === selected.id ? deleteSnapshot.revision : "detail"}`}
						initialConfirmation={
							deleteSnapshot?.id === selected.id ? deleteSnapshot : undefined
						}
						file={selected}
						deferMode={uploadOpen}
						uploadNotice={deniedUploadNotice}
						requestedRevision={search.revision}
						workspace={workspace}
						onClose={() => void close()}
						onDeleted={() => {
							setNotice(
								"File deleted from the office. Its history is retained.",
							);
							void close();
						}}
						onBusyChange={setBusy}
					/>
				)}
			</div>
			{!selected && deniedUploadNotice}
			{uploadOpen && (
				<UploadDialog
					key={`${uploadModule}:${search.projectId ?? ""}`}
					module={uploadModule === "reports" ? "reports" : "projects"}
					recordId={uploadModule === "projects" ? (search.projectId ?? "") : ""}
					configured={!!query.data?.storageConfigured}
					onBusyChange={setBusy}
					onClose={() => void patch({ upload: undefined }, true)}
					onUploaded={() => {
						setNotice("File uploaded.");
						void patch({ upload: undefined }, true);
					}}
				/>
			)}
		</div>
	);
}
