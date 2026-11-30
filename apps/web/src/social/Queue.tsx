import type { ScheduledPost } from "../api";
import "./social.css";

export type SocialPostRow = {
	post: ScheduledPost;
	channelName: string;
	platform: string;
	authorName: string;
	schedule: string;
	sample: boolean;
};

export type PostGroup = {
	key: string;
	label?: string;
	rows: SocialPostRow[];
};

export type QueueProps = {
	groups: PostGroup[];
	selectedId?: string;
	canEdit: boolean;
	onOpen: (post: ScheduledPost) => void;
	onEdit: (post: ScheduledPost) => void;
};

function statusLabel(status: string) {
	return status.replaceAll("_", " ");
}

function QueueRow({
	row,
	selected,
	canEdit,
	onOpen,
	onEdit,
}: {
	row: SocialPostRow;
	selected: boolean;
	canEdit: boolean;
	onOpen: (post: ScheduledPost) => void;
	onEdit: (post: ScheduledPost) => void;
}) {
	const { post } = row;
	const accessibleContent =
		post.content.length > 120 ? `${post.content.slice(0, 117)}…` : post.content;
	return (
		<article
			className={`social-post-row${selected ? " is-selected" : ""}`}
			aria-label={`Post: ${accessibleContent}`}
			data-post-id={post.id}
		>
			<div className="social-post-open office-summary">
				<span className="social-post-heading">
					<span className="social-post-channel">
						<strong className="social-post-channel-name">
							{row.channelName}
						</strong>
						<span className="social-post-platform">{row.platform}</span>
						{row.sample && (
							<span className="badge badge-info badge-outline social-sample-badge">
								Demo channel
							</span>
						)}
					</span>
					<span
						className={`badge badge-outline social-post-status social-status-${post.status}`}
					>
						{statusLabel(post.status)}
					</span>
				</span>
				<button
					type="button"
					className="social-post-content office-summary-action text-left"
					aria-label={`Open post: ${post.content}`}
					aria-current={selected ? "true" : undefined}
					onClick={() => onOpen(post)}
				>
					<span className="social-post-copy">{post.content}</span>
				</button>
				<span className="social-post-metadata">
					<span className="social-post-owner">Saved by: {row.authorName}</span>
					<span className="social-post-schedule">{row.schedule}</span>
				</span>
			</div>
			{canEdit && (
				<button
					type="button"
					className="social-post-edit"
					onClick={() => onEdit(post)}
				>
					Edit
				</button>
			)}
		</article>
	);
}

/** Renders already-authorized queue records; filtering and ordering stay with the host. */
export default function Queue({
	groups,
	selectedId,
	canEdit,
	onOpen,
	onEdit,
}: QueueProps) {
	return (
		<section className="social-queue" aria-label="Social queue">
			{groups.map((group) => (
				<div className="social-post-group" key={group.key}>
					{group.label && (
						<h3 className="social-post-group-label">{group.label}</h3>
					)}
					<div className="social-post-list">
						{group.rows.map((row) => (
							<QueueRow
								key={row.post.id}
								row={row}
								selected={row.post.id === selectedId}
								canEdit={canEdit}
								onOpen={onOpen}
								onEdit={onEdit}
							/>
						))}
					</div>
				</div>
			))}
		</section>
	);
}
