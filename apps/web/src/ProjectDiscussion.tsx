import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import {
	type Board,
	createTaskFromMessage,
	deleteProjectMessage,
	listProjectDiscussion,
	type Member,
	saveProjectMessage,
} from "./api";
import ConversationBody from "./ConversationBody";
import ConversationComposer from "./ConversationComposer";
import {
	emptySelection,
	ReferenceLinks,
	sourceHref,
} from "./ConversationFields";
import ConversationReceipt, {
	type SavedConversation,
} from "./ConversationReceipt";
import type { ProjectMessage } from "./gen/office/v1/office_pb";
import MemberAvatar from "./MemberAvatar";
import { useSourceAnchor } from "./SourceLink";
import { Button, Field } from "./ui/controls";
import "./projects/discussion.css";

type Conversion = { source: ProjectMessage; board: Board | null };
type ConversionRequest = Parameters<typeof createTaskFromMessage>;

export default function ProjectDiscussion({
	projectId,
	members,
	boards,
	canEdit,
	canConvert,
	currentUser,
}: {
	projectId: string;
	members: Member[];
	boards: Board[];
	canEdit: boolean;
	canConvert: boolean;
	currentUser: Member;
}) {
	const cache = useQueryClient();
	const boardFieldId = useId();
	const [body, setBody] = useState("");
	const [savedConversation, setSavedConversation] =
		useState<SavedConversation | null>(null);
	const [parentId, setParentId] = useState("");
	const [edit, setEdit] = useState<ProjectMessage | null>(null);
	const [deleting, setDeleting] = useState<ProjectMessage | null>(null);
	const [selection, setSelection] = useState(emptySelection);
	const [convert, setConvert] = useState<Conversion | null>(null);
	const attemptedConversion = useRef<ConversionRequest | null>(null);
	const [conversionAttempted, setConversionAttempted] = useState(false);
	const [title, setTitle] = useState("");
	const discussion = useQuery({
		queryKey: ["project-discussion", projectId],
		queryFn: () => listProjectDiscussion(projectId),
		retry: false,
		refetchInterval: 20000,
	});
	const refresh = async () => {
		await Promise.all([
			cache.invalidateQueries({ queryKey: ["project-discussion", projectId] }),
			cache.invalidateQueries({ queryKey: ["notifications"] }),
			cache.invalidateQueries({ queryKey: ["workspace"] }),
		]);
	};
	const save = useMutation({
		// Freeze receipt intent before any background refresh can observe this write.
		onMutate: () => ({
			kind: "project_message" as const,
			contextId: projectId,
			expected: {
				mentionIds: [...selection.mentionIds],
				responseRecipientIds: [...selection.responseRecipientIds],
				parentId,
			},
			previous: (() => {
				const old = edit;
				return old
					? {
							mentionIds: [...old.mentionIds],
							responseRecipientIds: [...old.responseRecipientIds],
						}
					: undefined;
			})(),
			replyRecipientId: (() => {
				const authorId = discussion.data?.messages.find(
					(record) => record.id === parentId,
				)?.authorId;
				return authorId &&
					authorId !== currentUser.id &&
					members.some(
						(member) => member.id === authorId && member.status === "active",
					)
					? authorId
					: "";
			})(),
			previousRevision: edit?.revision,
		}),
		mutationFn: async () => {
			const result = await saveProjectMessage(
				{
					id: edit?.id,
					projectId,
					body: body.trim(),
					parentId,
					...selection,
				},
				edit?.revision || 0,
			);
			if (!result.message?.id || (edit && result.message.id !== edit.id))
				throw new Error(
					"The save response is missing the saved message. Your draft is still here.",
				);
			return result;
		},
		onSuccess: async (result, _variables, submitted) => {
			if (result.message && submitted)
				setSavedConversation({
					...submitted,
					id: result.message.id,
					revision: result.message.revision,
					unchanged: submitted.previousRevision === result.message.revision,
				});
			setBody("");
			setEdit(null);
			setParentId("");
			setSelection(emptySelection());
			await refresh();
		},
	});
	const task = useMutation({
		mutationFn: async () => {
			if (!attemptedConversion.current) {
				if (!convert?.board?.columns[0])
					throw new Error(
						"Choose a board with a column before creating the task.",
					);
				attemptedConversion.current = [
					convert.source.id,
					convert.source.revision,
					{
						id: "",
						projectId,
						boardId: convert.board.id,
						column: convert.board.columns[0],
						title: title.trim(),
						description: convert.source.body,
						assigneeId: "",
						priority: "medium",
						dueDate: "",
						revision: 0,
					},
				];
				setConversionAttempted(true);
			}
			const submitted = attemptedConversion.current;
			const result = await createTaskFromMessage(...submitted);
			if (
				!result.task?.id ||
				!result.message ||
				result.message.id !== submitted[0] ||
				result.message.linkedTaskId !== result.task.id ||
				result.task.sourceMessageId !== submitted[0] ||
				result.task.sourceMessageRevision !== submitted[1]
			) {
				throw new Error(
					"The conversion response is missing the saved task link. Retry this unchanged request to check the committed result.",
				);
			}
			return result;
		},
		onSuccess: async () => {
			setConvert(null);
			attemptedConversion.current = null;
			setConversionAttempted(false);
			await refresh();
		},
	});
	const remove = useMutation({
		mutationFn: async () => {
			if (!deleting) throw new Error("Choose a message before deleting.");
			const result = await deleteProjectMessage(deleting.id, deleting.revision);
			if (
				!result.message ||
				result.message.id !== deleting.id ||
				!result.message.deleted
			)
				throw new Error(
					"The delete response is missing the deleted message. Refresh the discussion to check its saved state.",
				);
			return result;
		},
		onSuccess: async () => {
			setDeleting(null);
			await refresh();
		},
	});
	const busy = save.isPending || task.isPending || remove.isPending;
	const replyParent = discussion.data?.messages.find(
		(message) => message.id === parentId,
	);
	useSourceAnchor(discussion.data);
	return (
		<section
			className="project-discussion mt-5 min-w-0 rounded-box border border-base-300 bg-base-100 p-4"
			aria-label="Project discussion"
		>
			<div className="flex justify-between gap-3">
				<div>
					<h3 className="text-lg font-semibold">Project discussion</h3>
					<p className="text-sm text-base-content/65">
						Questions and context shared across this project.
					</p>
				</div>
				<Button
					className="btn-ghost btn-sm"
					disabled={discussion.isFetching}
					onClick={() => void discussion.refetch()}
				>
					Refresh discussion
				</Button>
			</div>
			{discussion.isPending && (
				<p role="status" className="py-4">
					Loading discussion…
				</p>
			)}
			{discussion.isError && (
				<p role="alert" className="text-error">
					{discussion.error.message}
				</p>
			)}
			<div className="divide-y divide-base-300 mt-3">
				{discussion.data?.messages.map((message) => (
					<article
						key={message.id}
						id={`source-project_message-${message.id}`}
						className={`project-message py-4 ${message.parentId ? "ml-3 border-l-2 border-base-300 pl-3" : ""}`}
					>
						<div className="project-message-author">
							<MemberAvatar
								name={message.authorName}
								avatarUrl={
									members.find((member) => member.id === message.authorId)
										?.avatarUrl
								}
								avatarFileId={
									members.find((member) => member.id === message.authorId)
										?.avatarFileId
								}
								className="size-8"
							/>
							<p className="text-sm text-base-content/65">
								{message.parentId && (
									<a
										className="link"
										href={`#source-project_message-${message.parentId}`}
									>
										Reply to{" "}
										{discussion.data?.messages.find(
											(m) => m.id === message.parentId,
										)?.authorName || "earlier message"}
									</a>
								)}
								<strong>{message.authorName}</strong>{" "}
								{message.actorKind === "agent" ? "(AI)" : ""} ·{" "}
								{new Date(Number(message.createdAt) * 1000).toLocaleString()}
							</p>
						</div>
						<p className="whitespace-pre-wrap break-words mt-1">
							{message.deleted ? (
								"Message deleted"
							) : (
								<ConversationBody
									body={message.body}
									members={members}
									mentionIds={message.mentionIds}
									responseRecipientIds={message.responseRecipientIds}
								/>
							)}
						</p>
						{!message.deleted && (
							<>
								<p className="text-sm text-base-content/65">
									{message.mentionIds
										.map(
											(id) =>
												`@${members.find((m) => m.id === id)?.name || "Teammate"}`,
										)
										.join(" ")}
								</p>
								<ReferenceLinks references={message.references} />
								{message.responseRecipientIds.length > 0 && (
									<p className="text-xs text-warning">
										Response requested from{" "}
										{message.responseRecipientIds
											.map(
												(id) =>
													members.find((m) => m.id === id)?.name || "Teammate",
											)
											.join(", ")}
									</p>
								)}
								<div className="flex flex-wrap gap-2 mt-2">
									{canEdit && (
										<Button
											className="btn-ghost btn-sm"
											disabled={busy}
											onClick={() => {
												setEdit(null);
												setParentId(message.id);
												setBody("");
												setSelection(emptySelection());
											}}
										>
											Reply
										</Button>
									)}
									{canEdit &&
										(message.authorId === currentUser.id ||
											currentUser.role === "admin") &&
										(deleting?.id === message.id ? (
											<>
												<span className="text-sm">Delete this message?</span>
												<p className="project-action-preview">
													Revision {deleting.revision}: {deleting.body}
												</p>
												<Button
													className="btn-error btn-sm"
													disabled={busy}
													onClick={() => remove.mutate()}
												>
													Confirm delete message
												</Button>
												<Button
													className="btn-ghost btn-sm"
													disabled={busy}
													onClick={() => {
														setDeleting(null);
														remove.reset();
													}}
												>
													Keep message
												</Button>
											</>
										) : (
											<>
												<Button
													className="btn-ghost btn-sm"
													disabled={busy}
													onClick={() => {
														setEdit(structuredClone(message));
														setBody(message.body);
														setParentId(message.parentId);
														setSelection({
															mentionIds: [...message.mentionIds],
															references: [...message.references],
															responseRecipientIds: [
																...message.responseRecipientIds,
															],
														});
														save.reset();
													}}
												>
													Edit message
												</Button>
												<Button
													className="btn-ghost btn-sm"
													disabled={busy}
													onClick={() => {
														setDeleting(structuredClone(message));
														remove.reset();
													}}
												>
													Delete message
												</Button>
											</>
										))}
									{message.linkedTaskId ? (
										<a
											href={sourceHref("task", message.linkedTaskId)}
											className="link text-sm"
										>
											Open created task
										</a>
									) : (
										canConvert && (
											<Button
												className="btn-outline btn-sm"
												disabled={busy || !!convert}
												onClick={() => {
													setConvert({
														source: structuredClone(message),
														board: boards[0]
															? structuredClone(boards[0])
															: null,
													});
													attemptedConversion.current = null;
													setConversionAttempted(false);
													setTitle(message.body.split("\n")[0].slice(0, 200));
													task.reset();
												}}
											>
												Create task from message
											</Button>
										)
									)}
								</div>
							</>
						)}
					</article>
				))}
			</div>
			{remove.isError && (
				<p role="alert" className="text-error">
					{remove.error.message} Your confirmation still refers to the message
					you reviewed. Keep the message and reopen deletion to review its
					latest revision.
				</p>
			)}
			{discussion.data?.messages.length === 0 && (
				<p className="py-4 text-sm text-base-content/65">
					No messages yet. Share project context or ask a question.
				</p>
			)}
			{convert && (
				<form
					aria-label="Create task from message"
					className="project-conversion rounded-box border border-base-300 p-3 grid gap-3 my-3"
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy) task.mutate();
					}}
				>
					<h4 className="font-semibold">Create task from message</h4>
					<p className="text-sm text-base-content/65">
						Source revision {convert.source.revision} ·{" "}
						{convert.source.authorName}
					</p>
					<blockquote className="project-action-preview">
						{convert.source.body}
					</blockquote>
					<Field label="Task title">
						{(control) => (
							<input
								{...control}
								className="input input-bordered w-full"
								value={title}
								onChange={(event) => setTitle(event.target.value)}
								required
								maxLength={200}
								disabled={busy || conversionAttempted}
							/>
						)}
					</Field>
					<Field id={boardFieldId} label="Task board">
						{(control) => (
							<select
								{...control}
								className="select select-bordered w-full"
								value={convert.board?.id || ""}
								onChange={(event) => {
									const board = boards.find(
										(item) => item.id === event.target.value,
									);
									setConvert(
										(current) =>
											current && {
												...current,
												board: board ? structuredClone(board) : null,
											},
									);
								}}
								required
								disabled={busy || conversionAttempted}
							>
								<option value="">Choose board</option>
								{convert.board &&
									!boards.some((board) => board.id === convert.board?.id) && (
										<option value={convert.board.id}>
											{convert.board.name}
										</option>
									)}
								{boards.map((board) => (
									<option key={board.id} value={board.id}>
										{board.name}
									</option>
								))}
							</select>
						)}
					</Field>
					{convert.board?.columns[0] && (
						<p className="text-sm">
							Starting column: {convert.board.columns[0]}
						</p>
					)}
					{!boards.length && (
						<p className="text-sm">Create a project board first.</p>
					)}
					{task.isError && (
						<p role="alert" className="text-error">
							{task.error.message} Your draft and observed source revision are
							preserved. Retry sends the same request. Cancel and reopen to
							review a changed source or edit this draft.
						</p>
					)}
					{conversionAttempted && (
						<p className="text-sm text-base-content/65">
							This attempt keeps its title, source revision and board unchanged
							so retrying can recover an already saved task.
						</p>
					)}
					<div className="flex gap-2">
						<Button
							type="submit"
							className="btn-primary btn-sm"
							disabled={busy || !title.trim() || !convert.board?.columns[0]}
							busy={task.isPending}
						>
							Create task
						</Button>
						<Button
							className="btn-ghost btn-sm"
							disabled={busy}
							onClick={() => {
								setConvert(null);
								attemptedConversion.current = null;
								setConversionAttempted(false);
								task.reset();
							}}
						>
							Cancel
						</Button>
					</div>
				</form>
			)}
			{canEdit && (
				<>
					{savedConversation && (
						<ConversationReceipt source={savedConversation} members={members} />
					)}
					{save.isError && (
						<p role="alert" className="text-error">
							{save.error.message} Your draft is preserved.
						</p>
					)}
					<ConversationComposer
						key={edit ? `edit:${edit.id}` : `reply:${parentId}`}
						className="mt-4 grid gap-2"
						label={
							edit
								? "Edit project message"
								: parentId
									? "Reply to project message"
									: "Add project message"
						}
						body={body}
						onBodyChange={setBody}
						projectId={projectId}
						replyTo={
							replyParent && {
								memberId: replyParent.authorId,
								name: replyParent.authorName,
							}
						}
						members={members}
						selection={selection}
						onSelectionChange={setSelection}
						disabled={busy}
						submitLabel={
							save.isPending
								? "Saving…"
								: edit
									? "Save message"
									: "Post message"
						}
						onSubmit={() => {
							if (busy) return;
							setSavedConversation(null);
							save.mutate();
						}}
					>
						{(parentId || edit) && (
							<Button
								type="button"
								className="btn-ghost btn-sm"
								disabled={busy}
								onClick={() => {
									setEdit(null);
									setParentId("");
									setBody("");
									setSelection(emptySelection());
									save.reset();
								}}
							>
								Cancel {edit ? "edit" : "reply"}
							</Button>
						)}
					</ConversationComposer>
				</>
			)}
		</section>
	);
}
