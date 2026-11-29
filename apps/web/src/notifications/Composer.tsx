import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import ActionIcon from "../ActionIcon";
import {
	createNotification,
	type Member,
	type Project,
	type Task,
} from "../api";
import { kinds } from "./format";

export type ComposerProps = {
	headingId?: string;
	members: Member[];
	projects?: Project[];
	tasks?: Task[];
	task?: Task;
	onClose: () => void;
	onBusyChange?: (busy: boolean) => void;
};
export function NotificationComposer({
	headingId,
	members,
	projects = [],
	tasks = [],
	task,
	onClose,
	onBusyChange,
}: ComposerProps) {
	const cache = useQueryClient();
	const [title, setTitle] = useState(
		task ? `Response requested: ${task.title}` : "",
	);
	const [body, setBody] = useState("");
	const [kind, setKind] = useState(task ? "response_request" : "notice");
	const [search, setSearch] = useState("");
	const [recipients, setRecipients] = useState<string[]>([]);
	const [source, setSource] = useState("");
	const attempt = useRef<{ payload: string; requestId: string } | null>(null);
	const sources = [
		...projects.map((p) => ({
			key: `project:${p.id}`,
			kind: "project",
			id: p.id,
			name: `Project: ${p.name}`,
		})),
		...tasks.map((t) => ({
			key: `task:${t.id}`,
			kind: "task",
			id: t.id,
			name: `Task: ${t.title}`,
		})),
	];
	const mutation = useMutation({
		mutationFn: async () => {
			const selected = sources.find((s) => s.key === source);
			const draft = {
				title: title.trim(),
				body: body.trim(),
				kind,
				recipientIds: recipients,
				sourceKind: task ? "task" : (selected?.kind ?? ""),
				sourceId: task?.id ?? selected?.id ?? "",
			};
			const payload = JSON.stringify(draft);
			if (attempt.current?.payload !== payload)
				attempt.current = { payload, requestId: crypto.randomUUID() };
			onBusyChange?.(true);
			try {
				return await createNotification({
					...draft,
					requestId: attempt.current.requestId,
				});
			} finally {
				onBusyChange?.(false);
			}
		},
		onSuccess: async () => {
			await cache.invalidateQueries({ queryKey: ["notifications"] });
			onClose();
		},
	});
	const eligible = members.filter((m) => m.status === "active");
	const matches = eligible.filter((m) =>
		`${m.name} ${m.jobTitle}`
			.toLocaleLowerCase()
			.includes(search.toLocaleLowerCase()),
	);
	return (
		<form
			className="rounded-box border border-base-300 bg-base-100 p-4 sm:p-6 mb-5"
			aria-label="Notification composer"
			onSubmit={(event) => {
				event.preventDefault();
				mutation.mutate();
			}}
		>
			<fieldset disabled={mutation.isPending} className="grid gap-4">
				<div className="flex justify-between items-center gap-3">
					<h2 id={headingId} className="text-xl font-semibold">
						{task ? "Request a response" : "Send notification"}
					</h2>
					<button
						type="button"
						className="btn btn-ghost btn-sm btn-square"
						aria-label="Close notification composer"
						onClick={onClose}
					>
						<ActionIcon name="close" />
					</button>
				</div>
				<p className="text-sm text-base-content/70">
					Notices share information. Requests ask a teammate to respond or act.
					A connected worker may pick up an eligible request, subject to access
					and worker availability. Pickup waits for the worker's next poll.
				</p>
				<label className="form-control grid gap-1">
					<span>Type</span>
					<select
						className="select select-bordered w-full"
						value={kind}
						onChange={(e) => setKind(e.target.value)}
					>
						{kinds.map(([value, name]) => (
							<option key={value} value={value}>
								{name}
							</option>
						))}
					</select>
				</label>
				<fieldset className="border border-base-300 rounded-box p-3">
					<legend className="px-1 font-medium">
						Recipients ({recipients.length}/20)
					</legend>
					<label className="grid gap-1">
						<span className="text-sm">Search recipients</span>
						<input
							type="search"
							className="input input-bordered w-full"
							value={search}
							onChange={(e) => setSearch(e.target.value)}
						/>
					</label>
					<div className="grid gap-1 max-h-48 overflow-y-auto mt-2 sm:grid-cols-2">
						{matches.map((m) => (
							<label
								key={m.id}
								className="flex gap-2 items-center p-2 cursor-pointer"
							>
								<input
									type="checkbox"
									className="checkbox checkbox-sm"
									checked={recipients.includes(m.id)}
									disabled={
										!recipients.includes(m.id) && recipients.length >= 20
									}
									onChange={(e) =>
										setRecipients((ids) =>
											e.target.checked
												? [...ids, m.id]
												: ids.filter((id) => id !== m.id),
										)
									}
								/>
								<span>
									{m.name}{" "}
									{m.kind === "agent" && (
										<span className="badge badge-outline badge-sm">AI</span>
									)}
								</span>
							</label>
						))}
					</div>
					{!matches.length && (
						<p className="text-sm py-2">
							No active teammates match your search.
						</p>
					)}
					{!!recipients.length && (
						<p className="text-sm text-base-content/70 mt-2">
							Selected:{" "}
							{eligible
								.filter((m) => recipients.includes(m.id))
								.map((m) => m.name)
								.join(", ")}
						</p>
					)}
				</fieldset>
				<label className="grid gap-1">
					<span>Title</span>
					<input
						className="input input-bordered w-full"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						required
						maxLength={200}
					/>
				</label>
				<label className="grid gap-1">
					<span>Message</span>
					<textarea
						className="textarea textarea-bordered min-h-28 w-full"
						value={body}
						onChange={(e) => setBody(e.target.value)}
						required
						maxLength={10000}
					/>
				</label>
				{task ? (
					<p className="text-sm">Linked task: {task.title}</p>
				) : (
					<label className="grid gap-1">
						<span>Related work (optional)</span>
						<select
							className="select select-bordered w-full"
							value={source}
							onChange={(e) => setSource(e.target.value)}
						>
							<option value="">No linked work</option>
							{sources.map((s) => (
								<option key={s.key} value={s.key}>
									{s.name}
								</option>
							))}
						</select>
					</label>
				)}
				{mutation.isError && (
					<p role="alert" className="text-error">
						{mutation.error.message} Your draft is preserved.
					</p>
				)}
				<div className="flex justify-end gap-2">
					<button type="button" className="btn btn-ghost" onClick={onClose}>
						Cancel
					</button>
					<button
						type="submit"
						className="btn btn-primary"
						disabled={!recipients.length || !title.trim() || !body.trim()}
					>
						{mutation.isPending ? "Sending…" : "Send notification"}
					</button>
				</div>
			</fieldset>
		</form>
	);
}
