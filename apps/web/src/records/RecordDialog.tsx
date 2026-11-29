import { type FormEvent, useId, useState } from "react";
import * as v from "valibot";
import ActionIcon from "../ActionIcon";
import type { Workspace } from "../api";
import { ProfileUpload } from "../Files";
import MemberAvatar from "../MemberAvatar";
import { validAvatarUrl } from "../profile/validation";
import { Button, Field } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Notice } from "../ui/feedback";

export type RecordDraft = {
	id: string;
	name: string;
	email: string;
	company: string;
	status: string;
	ownerId: string;
	notes: string;
	jobTitle: string;
	department: string;
	bio: string;
	avatarUrl: string;
	avatarFileId: string;
	role: string;
	kind: string;
	password: string;
	connectionId: string;
	content: string;
	scheduledAt: string;
	authorId: string;
};

function localDateTime(value: string) {
	if (!value) return "";
	const date = new Date(value);
	const pad = (part: number) => String(part).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function RecordDialog({
	kind,
	initial,
	data,
	busy,
	error,
	onClose,
	onSubmit,
}: {
	kind: "member" | "customer" | "post";
	initial: Record<string, unknown> | null;
	data: Workspace;
	busy: boolean;
	error?: string;
	onClose: () => void;
	onSubmit: (value: RecordDraft) => void;
}) {
	const [invalidField, setInvalidField] = useState<{
		name: keyof RecordDraft;
		message: string;
	} | null>(null);
	const [pictureBusy, setPictureBusy] = useState(false);
	const fieldId = useId();
	const isEdit = Boolean(initial);
	const readString = (key: keyof RecordDraft, fallback = "") => {
		const candidate = initial?.[key];
		return typeof candidate === "string" ? candidate : fallback;
	};
	const [values, setValues] = useState<RecordDraft>(() => ({
		id: readString("id"),
		name: readString("name"),
		email: readString("email"),
		company: readString("company"),
		status: readString("status", kind === "post" ? "draft" : "active"),
		ownerId: readString("ownerId", data.currentUser.id),
		notes: readString("notes"),
		jobTitle: readString("jobTitle"),
		department: readString("department"),
		bio: readString("bio"),
		avatarUrl: readString("avatarUrl"),
		avatarFileId: readString("avatarFileId"),
		role: readString("role", "member"),
		kind: readString("kind", "human"),
		password: "",
		connectionId: readString("connectionId", data.connections[0]?.id || ""),
		content: readString("content"),
		scheduledAt: localDateTime(readString("scheduledAt")),
		authorId: readString("authorId", data.currentUser.id),
	}));
	type TextField = Exclude<keyof RecordDraft, "id" | "password">;
	type FieldConfig = {
		name: TextField;
		label: string;
		type?: string;
		options?: Array<[string, string]>;
		textarea?: boolean;
	};
	const memberFields: FieldConfig[] = [
		{ name: "name", label: "Name" },
		...(values.kind === "agent"
			? []
			: [{ name: "email" as const, label: "Email", type: "email" }]),
		{ name: "jobTitle", label: "Job title" },
		{ name: "department", label: "Department" },
		{ name: "bio", label: "Bio", textarea: true },
		{
			name: "avatarUrl",
			label: "Profile picture URL (hosted HTTPS image)",
			type: "url",
		},
		{
			name: "role",
			label: "Role",
			options: [
				["admin", "Administrator"],
				["manager", "Manager"],
				["member", "Member"],
				["viewer", "Viewer"],
			],
		},
		{
			name: "status",
			label: "Status",
			options:
				values.kind === "agent"
					? [
							["active", "Active"],
							["inactive", "Inactive"],
						]
					: [
							["active", "Active"],
							["inactive", "Inactive"],
							["pending", "Pending setup"],
						],
		},
	];
	const customerFields: FieldConfig[] = [
		{ name: "name", label: "Contact name" },
		{ name: "company", label: "Company" },
		{ name: "email", label: "Email", type: "email" },
		{
			name: "status",
			label: "Status",
			options: [
				["lead", "Lead"],
				["active", "Active"],
				["inactive", "Inactive"],
			],
		},
		{
			name: "ownerId",
			label: "Owner",
			options: data.members.map((member): [string, string] => [
				member.id,
				member.name,
			]),
		},
		{ name: "notes", label: "Notes and context", textarea: true },
	];
	const postFields: FieldConfig[] = [
		{
			name: "connectionId",
			label: "Channel",
			options: data.connections.map((connection): [string, string] => [
				connection.id,
				connection.platform,
			]),
		},
		{ name: "content", label: "Post content", textarea: true },
		{ name: "scheduledAt", label: "Scheduled time", type: "datetime-local" },
		{
			name: "status",
			label: "Status",
			options: [
				["draft", "Draft"],
				["queued", "Queued"],
				["needs_review", "Needs review"],
			],
		},
	];
	const fields =
		kind === "member"
			? memberFields
			: kind === "customer"
				? customerFields
				: postFields;
	const labels = {
		member: "team member",
		customer: "customer",
		post: "post",
	};
	function update(name: TextField, value: string) {
		setValues((current) => ({
			...current,
			[name]: value,
			...(name === "avatarUrl" ? { avatarFileId: "" } : {}),
		}));
	}
	function rejectField(name: keyof RecordDraft, message: string) {
		setInvalidField({ name, message });
		document.getElementById(`${fieldId}-${name}`)?.focus();
	}
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy || pictureBusy) return;
		const requiredValue = kind === "post" ? values.content : values.name;
		const required = v.safeParse(
			v.pipe(v.string(), v.trim(), v.minLength(1)),
			requiredValue,
		);
		if (!required.success) {
			rejectField(
				kind === "post" ? "content" : "name",
				kind === "post" ? "Add some post content." : "Add a name.",
			);
			return;
		}
		if (
			values.kind !== "agent" &&
			values.email.trim() &&
			!v.safeParse(v.pipe(v.string(), v.email()), values.email).success
		) {
			rejectField("email", "Enter a valid email address.");
			return;
		}
		if (
			kind === "member" &&
			values.kind !== "agent" &&
			values.password &&
			values.password.length < 12
		) {
			rejectField(
				"password",
				"Use at least 12 characters for a temporary password.",
			);
			return;
		}
		if (
			kind === "member" &&
			new TextEncoder().encode(values.bio).length > 2000
		) {
			rejectField("bio", "Bio must be 2000 bytes or fewer.");
			return;
		}
		if (kind === "member" && !validAvatarUrl(values.avatarUrl.trim())) {
			rejectField(
				"avatarUrl",
				"Enter an HTTPS image URL without credentials (2048 bytes maximum).",
			);
			return;
		}
		setInvalidField(null);
		onSubmit({
			...values,
			id: isEdit ? values.id : "",
			scheduledAt:
				kind === "post" && values.scheduledAt
					? values.scheduledAt === localDateTime(readString("scheduledAt"))
						? readString("scheduledAt")
						: new Date(values.scheduledAt).toISOString()
					: values.scheduledAt,
		});
	}
	return (
		<Dialog
			labelledBy={`${fieldId}-title`}
			onClose={onClose}
			busy={busy || pictureBusy}
		>
			<section className="modal-box max-h-[90dvh] max-w-2xl overflow-hidden flex flex-col">
				<div className="flex items-start justify-between">
					<div>
						{kind !== "member" && (
							<p className="text-sm font-semibold uppercase tracking-wider text-base-content/50">
								{isEdit ? "Update record" : "New record"}
							</p>
						)}
						<h2 className="mt-1 text-2xl font-semibold" id={`${fieldId}-title`}>
							{isEdit ? "Edit " : "Add "}
							{labels[kind]}
						</h2>
					</div>
					<button
						type="button"
						className="btn btn-circle btn-ghost btn-sm"
						aria-label="Close dialog"
						title="Close dialog"
						onClick={onClose}
						disabled={busy || pictureBusy}
					>
						<ActionIcon name="close" />
					</button>
				</div>
				<p className="mt-2 text-sm text-base-content/60">
					{kind === "member"
						? isEdit
							? "Update this teammate’s profile and access. Changes apply when you save."
							: values.kind === "agent"
								? "Saving an AI user creates a member-bound key. Copy its secret now; it is shown once."
								: "Adding someone records them here; it does not send an invitation."
						: kind === "post"
							? "This saves a queue record only. It will not publish to a channel."
							: "Save changes to the shared workspace."}
				</p>
				{kind === "member" && (
					<div className="form-control mt-4">
						<span className="label-text font-medium">User type</span>
						{isEdit ? (
							<span className="badge badge-outline w-fit">
								{values.kind === "agent" ? "AI user" : "Human user"}
							</span>
						) : (
							<select
								aria-label="User type"
								className="select select-bordered"
								value={values.kind}
								onChange={(event) =>
									setValues((current) => ({
										...current,
										kind: event.target.value,
										email: event.target.value === "agent" ? "" : current.email,
										password:
											event.target.value === "agent" ? "" : current.password,
										status:
											event.target.value === "agent" &&
											current.status === "pending"
												? "active"
												: current.status,
									}))
								}
							>
								<option value="human">Human user</option>
								<option value="agent">AI user</option>
							</select>
						)}
					</div>
				)}
				{error && <Notice className="mt-4">{error}</Notice>}
				<form
					id={`${fieldId}-form`}
					className="mt-5 grid min-h-0 gap-4 overflow-y-auto sm:grid-cols-2 pr-1"
					onSubmit={submit}
				>
					{kind === "member" && (
						<section
							className="sm:col-span-2 rounded-box border border-base-300 p-3 flex flex-wrap items-center justify-between gap-3"
							aria-label="Member profile picture"
						>
							<div className="flex items-center gap-4">
								<MemberAvatar
									name={values.name || "New teammate"}
									avatarUrl={values.avatarUrl}
									avatarFileId={values.avatarFileId}
									className="size-16"
								/>
								<div>
									<h3 className="font-semibold">Profile picture</h3>
									<p className="text-sm text-base-content/65">
										Preview the picture before saving.
									</p>
								</div>
							</div>
							{values.id ? (
								<ProfileUpload
									memberId={data.currentUser.id}
									targetMemberId={values.id}
									staged
									onBusyChange={setPictureBusy}
									currentFileId={values.avatarFileId}
									disabled={busy}
									onUploaded={async (id) =>
										setValues((value) => ({
											...value,
											avatarFileId: id,
											avatarUrl: "",
										}))
									}
									onRemove={
										values.avatarFileId
											? async () =>
													setValues((value) => ({ ...value, avatarFileId: "" }))
											: undefined
									}
								/>
							) : (
								<p className="mt-3 text-sm text-base-content/65">
									Save this member first to upload or choose a gallery picture.
								</p>
							)}
						</section>
					)}
					{fields.map((field) => (
						<Field
							key={field.name}
							id={`${fieldId}-${field.name}`}
							label={field.label}
							error={
								invalidField?.name === field.name
									? invalidField.message
									: undefined
							}
							className={field.textarea ? "sm:col-span-2" : ""}
						>
							{(control) => (
								<>
									{field.options ? (
										<select
											{...control}
											className="select select-bordered w-full"
											value={values[field.name]}
											onChange={(event) =>
												update(field.name, event.target.value)
											}
										>
											{field.options.map(([value, label]) => (
												<option key={value} value={value}>
													{label}
												</option>
											))}
										</select>
									) : field.textarea ? (
										<textarea
											{...control}
											className={`textarea textarea-bordered w-full ${kind === "member" ? "min-h-20" : "min-h-28"}`}
											value={values[field.name]}
											onChange={(event) =>
												update(field.name, event.target.value)
											}
										/>
									) : (
										<input
											{...control}
											className="input input-bordered w-full"
											type={field.type || "text"}
											value={values[field.name]}
											onChange={(event) =>
												update(field.name, event.target.value)
											}
										/>
									)}
								</>
							)}
						</Field>
					))}
					{kind === "member" && values.kind !== "agent" && (
						<label className="form-control grid gap-2 sm:col-span-2">
							<span className="label-text font-medium">
								Temporary password{" "}
								<span className="font-normal text-base-content/55">
									(optional, at least 12 characters)
								</span>
							</span>
							<input
								className="input input-bordered w-full"
								id={`${fieldId}-password`}
								aria-invalid={invalidField?.name === "password" || undefined}
								aria-describedby={
									invalidField?.name === "password"
										? `${fieldId}-password-error`
										: undefined
								}
								type="password"
								autoComplete="new-password"
								value={values.password}
								onChange={(event) =>
									setValues((current) => ({
										...current,
										password: event.target.value,
									}))
								}
							/>
							{invalidField?.name === "password" && (
								<span
									id={`${fieldId}-password-error`}
									role="alert"
									className="text-sm text-error"
								>
									{invalidField.message}
								</span>
							)}
						</label>
					)}
				</form>
				<div className="modal-action shrink-0 border-t border-base-300 pt-4">
					<button
						type="button"
						className="btn btn-ghost"
						onClick={onClose}
						disabled={busy || pictureBusy}
					>
						Cancel
					</button>
					<Button
						type="submit"
						form={`${fieldId}-form`}
						className="btn btn-primary"
						busy={busy}
						disabled={pictureBusy}
					>
						{isEdit ? "Save changes" : `Add ${labels[kind]}`}
					</Button>
				</div>
			</section>
		</Dialog>
	);
}
