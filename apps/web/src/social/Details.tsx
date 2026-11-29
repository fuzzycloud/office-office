import type { ScheduledPost, Workspace } from "../api";
import { Button } from "../ui/controls";
import { Notice } from "../ui/feedback";
import { formatSchedule, type SchedulingZone } from "./time";

export default function SocialDetails({
	post,
	connection,
	workspace,
	zone,
	revision,
	canEdit,
	onEdit,
	onCompose,
	onFilter,
	onClose,
}: {
	post?: ScheduledPost;
	connection?: Workspace["connections"][number];
	workspace: Workspace;
	zone: SchedulingZone;
	revision?: number;
	canEdit: boolean;
	onEdit: () => void;
	onCompose: () => void;
	onFilter: () => void;
	onClose: () => void;
}) {
	const channel = post
		? workspace.connections.find((item) => item.id === post.connectionId)
		: connection;
	return (
		<article
			className="social-detail"
			aria-label={post ? "Post details" : connection?.name || "Social details"}
			id={
				post
					? `source-post-${post.id}`
					: connection
						? `source-connection-${connection.id}`
						: undefined
			}
		>
			<header className="social-detail-header">
				<h2 className="text-xl font-semibold">
					{post ? "Post details" : connection?.name || "Post unavailable"}
				</h2>
				<Button className="btn-ghost btn-sm" onClick={onClose}>
					Close details
				</Button>
			</header>
			{!post && !connection ? (
				<p className="my-4">
					This link does not identify an available post or channel. Clear the
					selection to return to the queue.
				</p>
			) : (
				<>
					{post && revision && revision !== post.revision ? (
						<Notice tone="warning">
							Revision {revision} was requested. Current revision{" "}
							{post.revision} is shown; historical post bodies are unavailable.
						</Notice>
					) : null}
					<dl className="social-detail-facts">
						<div>
							<dt>Channel</dt>
							<dd>{channel?.name || "Channel unavailable"}</dd>
						</div>
						<div>
							<dt>Platform</dt>
							<dd>{channel?.platform || "Platform unavailable"}</dd>
						</div>
						<div>
							<dt>Connection</dt>
							<dd>
								{channel?.status || "Connection unavailable"}
								{channel?.demo ? " · Demo channel" : ""}
							</dd>
						</div>
						{post && (
							<>
								<div>
									<dt>Status</dt>
									<dd>{post.status.replaceAll("_", " ")}</dd>
								</div>
								<div>
									<dt>Saved by</dt>
									<dd>
										{workspace.members.find((item) => item.id === post.authorId)
											?.name || "Writer unavailable"}
									</dd>
								</div>
								<div>
									<dt>Schedule</dt>
									<dd>
										{formatSchedule(post.scheduledAt, zone, navigator.language)}
									</dd>
								</div>
								<div>
									<dt>Revision</dt>
									<dd>{post.revision}</dd>
								</div>
							</>
						)}
					</dl>
					{post && (
						<p className="whitespace-pre-wrap break-words my-4">
							{post.content}
						</p>
					)}
					<p className="text-sm text-base-content/65 my-4">
						Planning only. No post is published from this workspace. Account
						connection and live publishing are unavailable.
					</p>
					<div className="flex flex-wrap gap-2">
						{canEdit &&
							(post ? (
								<Button className="btn-outline btn-sm" onClick={onEdit}>
									Edit
								</Button>
							) : (
								<Button className="btn-primary btn-sm" onClick={onCompose}>
									Compose for this channel
								</Button>
							))}
						{connection && (
							<Button className="btn-sm" onClick={onFilter}>
								View channel posts
							</Button>
						)}
					</div>
				</>
			)}
		</article>
	);
}
