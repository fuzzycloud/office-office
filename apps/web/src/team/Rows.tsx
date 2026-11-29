import type { Member } from "../api";
import MemberAvatar from "../MemberAvatar";
import "./team.css";

export type TeamRowsProps = {
	members: Member[];
	selectedId?: string;
	currentUserId: string;
	canEdit: boolean;
	onOpen: (member: Member) => void;
	onEdit: (member: Member) => void;
};

function displayStatus(status: string) {
	if (status === "pending") return "Pending setup";
	return status[0].toUpperCase() + status.slice(1);
}

function displayRole(role: string) {
	return role[0].toUpperCase() + role.slice(1);
}

/** Compact record list. Filtering, selection state, permissions, and writes stay with the caller. */
export function TeamRows({
	members,
	selectedId,
	currentUserId,
	canEdit,
	onOpen,
	onEdit,
}: TeamRowsProps) {
	return (
		<div className="team-rows">
			<table
				className={canEdit ? "team-rows-table has-actions" : "team-rows-table"}
				aria-label="Team members"
			>
				<thead>
					<tr>
						<th scope="col">Person</th>
						<th scope="col">Role</th>
						<th scope="col">Department</th>
						<th scope="col">Status</th>
						{canEdit && (
							<th scope="col">
								<span className="team-visually-hidden">Actions</span>
							</th>
						)}
					</tr>
				</thead>
				<tbody>
					{members.map((member) => {
						const selected = member.id === selectedId;
						const isCurrentUser = member.id === currentUserId;
						return (
							<tr
								key={member.id}
								id={`source-member-${member.id}`}
								className={selected ? "team-row is-selected" : "team-row"}
								aria-selected={selected}
							>
								<td className="team-person-cell">
									<div className="team-person">
										<MemberAvatar
											name={member.name}
											avatarUrl={member.avatarUrl}
											avatarFileId={member.avatarFileId}
											className="size-9"
										/>
										<div className="team-person-copy">
											<div className="team-person-heading">
												<button
													type="button"
													className="team-open"
													aria-label={`Open member: ${member.name}`}
													data-member-id={member.id}
													aria-current={selected ? "true" : undefined}
													onClick={() => onOpen(member)}
												>
													{member.name}
												</button>
												<span className="team-kind-badge">
													{member.kind === "agent" ? "AI user" : "Human"}
												</span>
												{isCurrentUser && (
													<span className="team-you-badge">You</span>
												)}
											</div>
											{member.email && (
												<span className="team-email">{member.email}</span>
											)}
											{member.bio && (
												<p className="team-bio-preview">{member.bio}</p>
											)}
										</div>
									</div>
								</td>
								<td>
									<span className="team-cell-label">Role</span>
									<span>{displayRole(member.role)}</span>
								</td>
								<td>
									<span className="team-cell-label">Department</span>
									<span>{member.department || "Not set"}</span>
								</td>
								<td>
									<span className="team-cell-label">Status</span>
									<span className={`team-status team-status-${member.status}`}>
										{displayStatus(member.status)}
									</span>
								</td>
								{canEdit && (
									<td className="team-actions-cell">
										<button
											type="button"
											className="team-edit"
											onClick={() => onEdit(member)}
										>
											Edit
										</button>
									</td>
								)}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}
