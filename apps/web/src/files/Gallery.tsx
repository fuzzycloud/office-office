import ActionIcon from "../ActionIcon";
import type { Workspace } from "../api";
import { FileImage } from "../FileImages";
import type { FileRecord } from "../gen/office/v1/office_pb";
import { Button, Field } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { categoryName, isImage } from "./format";
import type { FileSearch } from "./search";

export type GalleryProps = {
	workspace: Workspace;
	files: FileRecord[];
	search: FileSearch;
	fetching: boolean;
	busy: boolean;
	onSearch: (value: Partial<FileSearch>) => void;
	onOpen: (file: FileRecord) => void;
	onUpload: () => void;
	onRefresh: () => void;
	openerRef: (id: string, node: HTMLButtonElement | null) => void;
};

/** The host owns URL state and requests; image bytes remain authenticated and lazy. */
export default function Gallery({
	workspace,
	files,
	search,
	fetching,
	busy,
	onSearch,
	onOpen,
	onUpload,
	onRefresh,
	openerRef,
}: GalleryProps) {
	const uploader = (file: FileRecord) =>
		workspace.members.find((member) => member.id === file.uploadedBy)?.name ||
		"Office member";
	const images = files.filter(isImage);
	const query = (search.q ?? "").trim().toLocaleLowerCase();
	const filtered = images.filter(
		(file) =>
			(!search.category || file.module === search.category) &&
			(!search.projectId ||
				(file.module === "projects" && file.recordId === search.projectId)) &&
			(!query ||
				`${file.name} ${uploader(file)}`.toLocaleLowerCase().includes(query)),
	);
	const uploadCategory =
		search.category === "projects" || search.category === "reports"
			? search.category
			: undefined;
	const canUpload =
		search.category !== "profile" &&
		(uploadCategory
			? workspace.permissions.includes(`${uploadCategory}:write`)
			: ["projects", "reports"].some((module) =>
					workspace.permissions.includes(`${module}:write`),
				));
	return (
		<section aria-label="Image gallery" className="file-gallery">
			<fieldset
				className="file-toolbar"
				disabled={busy}
				aria-label="Filter images"
			>
				<Field label="Search images">
					{(control) => (
						<input
							{...control}
							className="input input-bordered w-full"
							type="search"
							placeholder="Filename or uploader"
							value={search.q ?? ""}
							maxLength={200}
							onChange={(event) =>
								onSearch({ q: event.target.value || undefined })
							}
						/>
					)}
				</Field>
				<Field label="Category">
					{(control) => (
						<select
							{...control}
							className="select select-bordered w-full"
							value={search.category ?? ""}
							onChange={(event) =>
								onSearch({
									category:
										event.target.value === "projects" ||
										event.target.value === "reports" ||
										event.target.value === "profile"
											? event.target.value
											: undefined,
									projectId: undefined,
								})
							}
						>
							<option value="">All categories</option>
							<option value="projects">Project files</option>
							<option value="reports">Report files</option>
							<option value="profile">Profile pictures</option>
						</select>
					)}
				</Field>
				{(!search.category || search.category === "projects") && (
					<Field label="Project">
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								value={search.projectId ?? ""}
								onChange={(event) =>
									onSearch({ projectId: event.target.value || undefined })
								}
							>
								<option value="">All projects</option>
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
						disabled={fetching}
						onClick={onRefresh}
					>
						<ActionIcon name="refresh" />
						Refresh images
					</Button>
					{canUpload && (
						<Button className="btn-primary btn-sm" onClick={onUpload}>
							<ActionIcon name="upload" />
							Upload files
						</Button>
					)}
				</div>
			</fieldset>
			<p role="status" className="file-count">
				{filtered.length} {filtered.length === 1 ? "image" : "images"}
				{filtered.length !== images.length ? ` of ${images.length}` : ""}
			</p>
			{filtered.length ? (
				<ul className="file-image-grid">
					{filtered.map((file) => (
						<li key={file.id} className="file-image-card">
							<div className="file-image-surface">
								<FileImage id={file.id} name={file.name} />
								<button
									ref={(node) => openerRef(file.id, node)}
									type="button"
									className="btn btn-sm file-preview-button"
									aria-label={`Preview ${file.name}`}
									disabled={busy}
									onClick={() => onOpen(file)}
								>
									<ActionIcon name="image" />
									Preview
								</button>
							</div>
							<p className="file-image-title" title={file.name}>
								{file.name}
							</p>
							<p>{uploader(file)}</p>
							<p>
								{categoryName(file.module)}
								{file.module === "projects" && file.recordId
									? ` / ${workspace.projects.find((project) => project.id === file.recordId)?.name || "Linked project"}`
									: ""}
							</p>
						</li>
					))}
				</ul>
			) : (
				<Empty
					title={images.length ? "No matching images" : "No images yet"}
					body={
						images.length
							? "Try another search, category or project."
							: "Images uploaded to your office will appear here."
					}
				/>
			)}
		</section>
	);
}
