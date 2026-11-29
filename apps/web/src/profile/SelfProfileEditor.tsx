import { useEffect, useRef, useState } from "react";
import { getMember, type Member } from "../api";
import { ProfileUpload } from "../Files";
import MemberAvatar from "../MemberAvatar";
import { Button, Field } from "../ui/controls";
import { Notice, Toast } from "../ui/feedback";
import { validAvatarUrl } from "./validation";

type Draft = { bio: string; avatarUrl: string; avatarFileId: string };
const fields = ({
	bio,
	avatarUrl,
	avatarFileId = "",
}: Pick<Member, "bio" | "avatarUrl" | "avatarFileId">): Draft => ({
	bio,
	avatarUrl,
	avatarFileId,
});
const fingerprint = (
	draft: Pick<Member, "bio" | "avatarUrl" | "avatarFileId">,
) => JSON.stringify([draft.bio, draft.avatarUrl, draft.avatarFileId ?? ""]);

/** Self-only profile fields; account policy and session ownership stay with the host. */
export default function SelfProfileEditor({
	member,
	onSave,
	onClose,
	onBusyChange,
}: {
	member: Member;
	onSave: (
		bio: string,
		avatarUrl: string,
		avatarFileId: string,
	) => Promise<Member>;
	onClose?: () => void;
	onBusyChange?: (busy: boolean) => void;
}) {
	const [baseline, setBaseline] = useState(() => fields(member));
	const [draft, setDraft] = useState(() => fields(member));
	const [saving, setSaving] = useState(false);
	const [pictureBusy, setPictureBusy] = useState(false);
	const [error, setError] = useState("");
	const [saved, setSaved] = useState(false);
	const [reloading, setReloading] = useState(false);
	const write = useRef(false);
	const busy = saving || pictureBusy || reloading;
	const changed = fingerprint(member) !== fingerprint(baseline);
	useEffect(() => {
		onBusyChange?.(busy);
	}, [busy, onBusyChange]);
	useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
	function update(value: Partial<Draft>) {
		setDraft((current) => ({ ...current, ...value }));
		setSaved(false);
	}
	async function persist(submitted: Draft) {
		if (write.current) throw new Error("A profile save is already pending.");
		write.current = true;
		setSaving(true);
		setError("");
		setSaved(false);
		try {
			if (new TextEncoder().encode(submitted.bio).length > 2000)
				throw new Error("Bio must be 2000 bytes or fewer.");
			if (!validAvatarUrl(submitted.avatarUrl.trim()))
				throw new Error(
					"Enter an HTTPS image URL without credentials (2048 bytes maximum).",
				);
			const receipt = await onSave(
				submitted.bio,
				submitted.avatarUrl.trim(),
				submitted.avatarFileId,
			);
			if (receipt.id !== member.id)
				throw new Error(
					"The profile response returned a different member. Your draft is kept.",
				);
			const confirmed = fields(receipt);
			setBaseline(confirmed);
			setDraft(confirmed);
			setSaved(true);
		} catch (cause) {
			setError(
				`${cause instanceof Error ? cause.message : "Could not save your profile."} Your draft is kept.`,
			);
			throw cause;
		} finally {
			write.current = false;
			setSaving(false);
		}
	}
	async function reload() {
		if (busy || write.current) return;
		setReloading(true);
		try {
			const latest = fields(await getMember(member.id));
			setBaseline(latest);
			setDraft(latest);
			setError("");
			setSaved(false);
		} catch (cause) {
			setError(
				`${cause instanceof Error ? cause.message : "Could not reload your profile."} Your draft is kept.`,
			);
		} finally {
			setReloading(false);
		}
	}
	return (
		<div className="self-profile-editor grid min-w-0 gap-4">
			<div className="flex min-w-0 items-center gap-3">
				<MemberAvatar
					name={member.name}
					avatarUrl={draft.avatarUrl}
					avatarFileId={draft.avatarFileId}
					className="size-14 shrink-0"
				/>
				<div className="min-w-0 break-words">
					<h3 className="text-lg font-semibold">{member.name}</h3>
					<p className="text-sm text-base-content/65">
						{member.email || "AI user"}
					</p>
					<p className="text-sm text-base-content/65">
						{[member.jobTitle, member.department].filter(Boolean).join(" · ")}
					</p>
				</div>
			</div>
			{changed && (
				<Notice>
					<span>
						Your saved profile changed. Your draft is kept. Reloading replaces
						your unsaved edits.
					</span>
					<Button
						className="btn-sm"
						disabled={busy}
						onClick={() => void reload()}
					>
						Reload saved profile
					</Button>
				</Notice>
			)}
			<ProfileUpload
				memberId={member.id}
				currentFileId={draft.avatarFileId}
				disabled={saving || reloading}
				onBusyChange={setPictureBusy}
				onUploaded={async (avatarFileId) => {
					await persist({ ...draft, avatarUrl: "", avatarFileId });
				}}
				onRemove={
					draft.avatarFileId
						? async () => {
								await persist({ ...draft, avatarUrl: "", avatarFileId: "" });
							}
						: undefined
				}
			/>
			<form
				className="grid gap-4"
				aria-label="Your profile"
				onSubmit={(event) => {
					event.preventDefault();
					if (!busy && !write.current) void persist(draft).catch(() => {});
				}}
			>
				<fieldset disabled={busy} className="grid min-w-0 gap-4">
					<Field
						label="Profile picture URL (hosted HTTPS image)"
						hint="A hosted URL replaces your uploaded picture. Leave blank to use initials."
					>
						{(control) => (
							<input
								{...control}
								className="input input-bordered w-full"
								type="url"
								value={draft.avatarUrl}
								onChange={(event) =>
									update({ avatarUrl: event.target.value, avatarFileId: "" })
								}
								placeholder="https://example.com/photo.jpg"
							/>
						)}
					</Field>
					<Field label="Bio" hint="Up to 2000 bytes.">
						{(control) => (
							<textarea
								{...control}
								className="textarea textarea-bordered min-h-24 w-full"
								maxLength={2000}
								value={draft.bio}
								onChange={(event) => update({ bio: event.target.value })}
							/>
						)}
					</Field>
					{error && <Notice>{error}</Notice>}
					{saved && (
						<Toast onDismiss={() => setSaved(false)}>Profile saved.</Toast>
					)}
					<div className="flex flex-wrap gap-2">
						<Button type="submit" className="btn-primary btn-sm" busy={saving}>
							Save profile
						</Button>
						{onClose && (
							<Button className="btn-ghost btn-sm" onClick={onClose}>
								Close profile editor
							</Button>
						)}
					</div>
				</fieldset>
			</form>
		</div>
	);
}
