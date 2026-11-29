import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useRef } from "react";
import ActionIcon from "../ActionIcon";
import type { Member, Workspace } from "../api";
import MemberAvatar from "../MemberAvatar";
import { ContextPanel } from "../ui/ContextPanel";
import { Button, Field } from "../ui/controls";
import { Empty, Notice } from "../ui/feedback";
import { TeamRows } from "./Rows";
import { matchesMemberQuery, type TeamSearch } from "./search";
import "./team.css";

const roles = [
	["admin", "Administrator"],
	["manager", "Manager"],
	["member", "Member"],
	["viewer", "Viewer"],
] as const;
const kinds = [
	["human", "Human user"],
	["agent", "AI user"],
] as const;
const statuses = [
	["active", "Active"],
	["inactive", "Inactive"],
	["pending", "Pending setup"],
] as const;
const display = (
	options: readonly (readonly [string, string])[],
	value: string,
) => options.find(([key]) => key === value)?.[1] ?? value;

export default function TeamWorkspace({
	workspace,
	canManage,
	onEdit,
	onEditProfile,
}: {
	workspace: Workspace;
	canManage: boolean;
	onEdit: (member: Member) => void;
	onEditProfile: () => void;
}) {
	const search = useSearch({ from: "/team" });
	const navigate = useNavigate({ from: "/team" });
	const opener = useRef<HTMLElement | null>(null);
	const searchInput = useRef<HTMLInputElement>(null);
	const patch = (value: Partial<TeamSearch>, replace = false) =>
		navigate({
			search: (old) => ({ ...old, ...value }),
			replace,
			resetScroll: false,
		});
	const requested = Boolean(search.sourceKind || search.sourceId);
	const selected =
		search.sourceKind === "member"
			? workspace.members.find((member) => member.id === search.sourceId)
			: undefined;
	const members = workspace.members.filter(
		(member) =>
			matchesMemberQuery(member, search.q) &&
			(!search.kind || member.kind === search.kind) &&
			(!search.role || member.role === search.role) &&
			(!search.status || member.status === search.status),
	);
	const deniedProfile =
		search.edit === "profile" &&
		selected &&
		selected.id !== workspace.currentUser.id;
	const editorDenied =
		deniedProfile ||
		(!canManage && Boolean(search.create || search.edit === "member"));
	const editorNotice = editorDenied ? (
		<Notice>
			{deniedProfile
				? "You can edit only your own profile."
				: "Only administrators can create or edit team accounts."}{" "}
			<Button
				className="btn-sm"
				onClick={() => void patch({ create: undefined, edit: undefined }, true)}
			>
				Dismiss editor request
			</Button>
		</Notice>
	) : null;
	async function close() {
		const id = selected?.id;
		await patch({
			sourceKind: undefined,
			sourceId: undefined,
			revision: undefined,
			edit: undefined,
		});
		requestAnimationFrame(() => {
			const row = Array.from(
				document.querySelectorAll<HTMLButtonElement>("button[data-member-id]"),
			).find((node) => node.dataset.memberId === id);
			(opener.current?.isConnected
				? opener.current
				: (row ?? searchInput.current)
			)?.focus({
				preventScroll: true,
			});
		});
	}
	function open(member: Member) {
		opener.current =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		void patch({
			sourceKind: "member",
			sourceId: member.id,
			revision: undefined,
			edit: undefined,
		});
	}
	return (
		<div className={`team-workspace ${selected ? "has-member-detail" : ""}`}>
			<section className="team-main" aria-label="Team directory">
				<p className="team-intro">
					People and AI users working in your office.
				</p>
				{!selected && editorNotice}
				<fieldset className="team-toolbar" aria-label="Filter team">
					<Field label="Search team">
						{(control) => (
							<input
								{...control}
								ref={searchInput}
								type="search"
								className="input input-bordered w-full"
								placeholder="Name, email, role or department"
								maxLength={200}
								value={search.q ?? ""}
								onChange={(event) =>
									void patch({ q: event.target.value || undefined }, true)
								}
							/>
						)}
					</Field>
					{(
						[
							["kind", "User type", "All user types", kinds],
							["role", "Role", "All roles", roles],
							["status", "Status", "All statuses", statuses],
						] as const
					).map(([key, label, all, options]) => (
						<Field key={key} label={label}>
							{(control) => (
								<select
									{...control}
									className="select select-bordered w-full"
									value={search[key] ?? ""}
									onChange={(event) =>
										void patch({ [key]: event.target.value || undefined }, true)
									}
								>
									<option value="">{all}</option>
									{options.map(([value, text]) => (
										<option key={value} value={value}>
											{text}
										</option>
									))}
								</select>
							)}
						</Field>
					))}
					{(search.q || search.kind || search.role || search.status) && (
						<Button
							className="btn-ghost btn-sm"
							onClick={() =>
								void patch(
									{
										q: undefined,
										kind: undefined,
										role: undefined,
										status: undefined,
									},
									true,
								)
							}
						>
							Clear filters
						</Button>
					)}
				</fieldset>
				{requested && !selected && (
					<Notice>
						<div>
							<p className="font-semibold">Member unavailable</p>
							<p>
								This member link could not be found in the records you can
								access.
							</p>
						</div>
						<Button className="btn-ghost btn-sm" onClick={() => void close()}>
							Clear member link
						</Button>
					</Notice>
				)}
				<p className="team-count">
					{members.length} of {workspace.members.length} team members
				</p>
				{members.length ? (
					<TeamRows
						members={members}
						selectedId={selected?.id}
						currentUserId={workspace.currentUser.id}
						canEdit={canManage}
						onOpen={open}
						onEdit={onEdit}
					/>
				) : (
					<Empty
						title={
							workspace.members.length
								? "No matching teammates"
								: "No team members yet"
						}
						body="Try another search or clear the filters."
					/>
				)}
			</section>
			{selected && (
				<ContextPanel
					label={selected.name}
					deferMode={Boolean(
						(canManage && (search.create || search.edit === "member")) ||
							(!search.create &&
								search.edit === "profile" &&
								selected.id === workspace.currentUser.id),
					)}
					onClose={() => void close()}
				>
					<article className="team-detail" aria-label={selected.name}>
						<header className="team-detail-header">
							<div className="flex items-center gap-3">
								<MemberAvatar
									name={selected.name}
									avatarUrl={selected.avatarUrl}
									avatarFileId={selected.avatarFileId}
									className="size-14"
								/>
								<h2>{selected.name}</h2>
							</div>
							<Button
								className="btn-ghost btn-square btn-sm"
								aria-label="Close member details"
								onClick={() => void close()}
							>
								<ActionIcon name="close" />
							</Button>
						</header>
						{editorNotice}
						<dl className="team-detail-facts">
							{(
								[
									["Email", selected.email || "No email recorded"],
									["Job title", selected.jobTitle || "No job title recorded"],
									[
										"Department",
										selected.department || "No department recorded",
									],
									["User type", display(kinds, selected.kind)],
									["Role", display(roles, selected.role)],
									["Status", display(statuses, selected.status)],
								] as const
							).map(([label, value]) => (
								<div key={label}>
									<dt>{label}</dt>
									<dd>{value}</dd>
								</div>
							))}
						</dl>
						<section aria-label="Member bio">
							<h3>Bio</h3>
							<p className="team-bio">{selected.bio || "No bio yet."}</p>
						</section>
						<div className="flex flex-wrap gap-2">
							{selected.id === workspace.currentUser.id && (
								<Button className="btn-outline btn-sm" onClick={onEditProfile}>
									Edit my profile
								</Button>
							)}
							{canManage && (
								<Button
									className="btn-outline btn-sm"
									onClick={() => onEdit(selected)}
								>
									Edit teammate
								</Button>
							)}
						</div>
						{selected.kind === "agent" && canManage && (
							<p className="text-sm text-base-content/65">
								<Link to="/settings" className="link">
									Manage AI keys in Settings
								</Link>
							</p>
						)}
					</article>
				</ContextPanel>
			)}
		</div>
	);
}
