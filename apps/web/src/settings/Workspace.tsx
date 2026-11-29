import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Member, SettingsInput, Workspace } from "../api";
import SelfProfileEditor from "../profile/SelfProfileEditor";
import { Field } from "../ui/controls";
import AgentKeys from "./AgentKeys";
import SettingsEditor from "./Editor";
import { themes } from "./themes";
import "./settings.css";

export default function SettingsWorkspace({
	workspace,
	theme,
	onTheme,
	onSave,
	onSaveProfile,
	onRevealSecret,
	onRotateSelf,
	readError,
	credentialBusy,
}: {
	workspace: Workspace;
	theme: string;
	onTheme: (theme: string) => void;
	onSave: (settings: SettingsInput) => Promise<Workspace["settings"]>;
	onSaveProfile: (
		bio: string,
		avatarUrl: string,
		avatarFileId: string,
	) => Promise<Member>;
	onRevealSecret: (secret: string, identity: string) => void;
	onRotateSelf?: () => Promise<void>;
	readError?: string;
	credentialBusy?: boolean;
}) {
	const cache = useQueryClient();
	const canManage = workspace.currentUser.role === "admin";
	return (
		<div className="settings-workspace">
			<div className="settings-layout">
				<div className="settings-primary">
					<section className="settings-section" aria-label="Browser appearance">
						<h2>Appearance</h2>
						<Field
							label="Color theme"
							hint="Applies immediately in this browser. The shared office default is separate."
						>
							{(control) => (
								<select
									{...control}
									className="select select-bordered w-full"
									value={theme}
									onChange={(event) => onTheme(event.target.value)}
								>
									{themes.map((value) => (
										<option key={value} value={value}>
											{value}
										</option>
									))}
								</select>
							)}
						</Field>
					</section>
					<div className="settings-section">
						<SettingsEditor
							settings={workspace.settings}
							canManage={canManage}
							readError={readError}
							onSave={onSave}
							onRefresh={() =>
								cache.invalidateQueries({ queryKey: ["workspace"] })
							}
						/>
					</div>
					<section className="settings-section" aria-label="Current access">
						<h2>Your access</h2>
						<p>
							Your role:{" "}
							<strong className="capitalize">
								{workspace.currentUser.role}
							</strong>
							. Humans and AI members use the same fixed permission presets.
						</p>
						<Link to="/roles" className="link">
							Roles &amp; permissions
						</Link>
					</section>
				</div>
				<div className="settings-secondary">
					<section className="settings-section" aria-label="Your profile">
						<h2>Your profile</h2>
						<SelfProfileEditor
							key={workspace.currentUser.id}
							member={workspace.currentUser}
							onSave={onSaveProfile}
						/>
					</section>
					<section className="settings-section" aria-label="Workspace storage">
						<h2>Workspace data</h2>
						<p>
							{workspace.persistentStorage
								? "Records are stored durably and survive server restarts."
								: "This temporary workspace resets when the server restarts."}
						</p>
						{workspace.demoMode && (
							<p>Sample records are labelled in their own workflows.</p>
						)}
						<p>
							Social planning does not publish posts. Account connection and
							live publishing remain unavailable.
						</p>
					</section>
				</div>
			</div>
			<AgentKeys
				workspace={workspace}
				canManage={canManage}
				readError={readError}
				credentialBusy={credentialBusy}
				onRevealSecret={onRevealSecret}
				onRotateSelf={onRotateSelf}
			/>
		</div>
	);
}
