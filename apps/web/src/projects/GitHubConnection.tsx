import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import {
	type GitHubConnection as Connection,
	connectGitHubRepository,
	disconnectGitHubRepository,
	getGitHubConnection,
	getGitHubStatus,
	listGitHubAudit,
	listGitHubInstallations,
	listGitHubRepositories,
	refreshGitHubConnection,
	setGitHubPublishers,
	type Workspace,
} from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { Button, Field } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Loading, Notice } from "../ui/feedback";

type Props = { projectId: string; workspace: Workspace; onClose: () => void };
type PublishingDraft = {
	baseline: Connection;
	memberIds: string[];
	dirty: boolean;
};
const message = (cause: unknown) =>
	cause instanceof Error ? cause.message : "The GitHub request failed.";
const timestamp = (value: bigint) =>
	value > 0n ? new Date(Number(value) * 1000).toLocaleString() : "Not checked";

export default function GitHubConnection({
	projectId,
	workspace,
	onClose,
}: Props) {
	const cache = useQueryClient();
	const heading = useId();
	const confirmHeading = useId();
	const admin = workspace.currentUser.role === "admin";
	const latest = useRef({
		admin,
		actorId: workspace.currentUser.id,
		projectId,
	});
	latest.current = { admin, actorId: workspace.currentUser.id, projectId };
	const alive = useRef(true);
	const inFlight = useRef(false);
	const [pending, setPending] = useState("");
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [confirmDisconnect, setConfirmDisconnect] = useState<Connection | null>(
		null,
	);
	const [installationPage, setInstallationPage] = useState(1);
	const [repositoryPage, setRepositoryPage] = useState(1);
	const [installationId, setInstallationId] = useState("");
	const [repositoryId, setRepositoryId] = useState("");
	const [auditOffset, setAuditOffset] = useState(0);
	const [draft, setDraft] = useState<PublishingDraft | null>(null);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const connectionKey = ["github-connection", projectId];
	const connectionQuery = useQuery({
		queryKey: connectionKey,
		queryFn: async ({ signal }) =>
			(await getGitHubConnection(projectId, { signal })) ?? null,
		retry: false,
	});
	const status = useQuery({
		queryKey: ["github-status"],
		queryFn: ({ signal }) => getGitHubStatus({ signal }),
		retry: false,
	});
	const audit = useQuery({
		queryKey: ["github-audit", projectId, auditOffset],
		queryFn: ({ signal }) =>
			listGitHubAudit(projectId, 25, auditOffset, { signal }),
		retry: false,
	});
	const installations = useQuery({
		queryKey: ["github-installations", installationPage],
		queryFn: async ({ signal }) => {
			const identity = sessionIdentity(),
				actorId = latest.current.actorId;
			const result = await listGitHubInstallations(installationPage, {
				signal,
			});
			requireCurrentSession(identity);
			if (!latest.current.admin || latest.current.actorId !== actorId)
				throw new Error("Administrator access changed. Reload the workspace.");
			return result;
		},
		enabled: admin && status.data?.configured === true,
		retry: false,
	});
	const repositories = useQuery({
		queryKey: ["github-repositories", installationId, repositoryPage],
		queryFn: async ({ signal }) => {
			const identity = sessionIdentity(),
				actorId = latest.current.actorId;
			const result = await listGitHubRepositories(
				BigInt(installationId),
				repositoryPage,
				{ signal },
			);
			requireCurrentSession(identity);
			if (!latest.current.admin || latest.current.actorId !== actorId)
				throw new Error("Administrator access changed. Reload the workspace.");
			return result;
		},
		enabled: admin && status.data?.configured === true && !!installationId,
		retry: false,
	});
	const connection = connectionQuery.data;
	useEffect(() => {
		if (connection)
			setDraft((previous) =>
				previous?.dirty
					? previous
					: {
							baseline: connection,
							memberIds: [...connection.publisherIds],
							dirty: false,
						},
			);
		else if (connection === null)
			setDraft((previous) => (previous?.dirty ? previous : null));
	}, [connection]);
	const stale =
		!!draft && !!connection && draft.baseline.revision !== connection.revision;
	const busy = !!pending;
	const blocked = busy || connectionQuery.isError || !connectionQuery.isSuccess;
	const eligible = workspace.members.filter(
		(member) =>
			member.status === "active" &&
			["admin", "manager", "member"].includes(member.role),
	);
	const memberName = (id: string) =>
		workspace.members.find((member) => member.id === id)?.name || id;
	function owned(identity: string, actorId: string) {
		return (
			alive.current &&
			latest.current.admin &&
			latest.current.actorId === actorId &&
			latest.current.projectId === projectId &&
			identity === sessionIdentity()
		);
	}
	async function act(kind: string, operation: () => Promise<Connection>) {
		if (
			inFlight.current ||
			!latest.current.admin ||
			latest.current.projectId !== projectId ||
			blocked
		)
			return;
		const identity = sessionIdentity(),
			actorId = latest.current.actorId;
		inFlight.current = true;
		setPending(kind);
		setError("");
		setNotice("");
		try {
			const receipt = await operation();
			requireCurrentSession(identity);
			if (!owned(identity, actorId)) return;
			// Retire older reads before publishing the confirmed mutation receipt.
			await cache.cancelQueries({ queryKey: connectionKey });
			if (!owned(identity, actorId)) return;
			cache.setQueryData(connectionKey, receipt);
			setDraft((previous) =>
				kind === "refresh" && previous?.dirty
					? previous
					: {
							baseline: receipt,
							memberIds: [...receipt.publisherIds],
							dirty: false,
						},
			);
			setConfirmDisconnect(null);
			setNotice(
				kind === "connect"
					? "Repository connected. Publishing access is read-only."
					: kind === "publishers"
						? "Publishing access saved."
						: kind === "disconnect"
							? "Repository disconnected."
							: `Connection checked: ${receipt.status.replaceAll("_", " ")}.`,
			);
			void cache.invalidateQueries({ queryKey: ["github-audit", projectId] });
		} catch (cause) {
			if (owned(identity, actorId))
				setError(
					`${message(cause)} Reload the connection to check its current state before another change.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setPending("");
		}
	}
	function connectSelected() {
		if (
			!admin ||
			!status.data?.configured ||
			!installationId ||
			!repositoryId ||
			blocked
		)
			return;
		if (
			!installations.data?.installations.some(
				(item) => item.id.toString() === installationId,
			) ||
			!repositories.data?.repositories.some(
				(item) => item.id.toString() === repositoryId,
			)
		)
			return;
		const submitted = {
			projectId,
			installationId: BigInt(installationId),
			repositoryId: BigInt(repositoryId),
			expectedRevision: connection?.revision ?? 0,
		};
		void act("connect", () => connectGitHubRepository(submitted));
	}
	function savePublishers(clear = false) {
		if (!draft || blocked || (!clear && stale)) return;
		const baseline = clear ? connection : draft.baseline;
		if (!baseline?.repository) return;
		const submitted = {
			projectId,
			expectedRevision: baseline.revision,
			memberIds: clear ? [] : [...draft.memberIds],
			repositoryId: baseline.repository.id,
			visibility: baseline.repository.visibility,
			outboundFields: [...baseline.outboundFields],
		};
		void act("publishers", () => setGitHubPublishers(submitted));
	}
	async function reloadPublishing() {
		if (inFlight.current || !latest.current.admin) return;
		const identity = sessionIdentity(),
			actorId = latest.current.actorId;
		inFlight.current = true;
		setPending("reload");
		setError("");
		try {
			const result = await connectionQuery.refetch();
			requireCurrentSession(identity);
			if (!owned(identity, actorId)) return;
			if (result.error) throw result.error;
			setDraft(
				result.data
					? {
							baseline: result.data,
							memberIds: [...result.data.publisherIds],
							dirty: false,
						}
					: null,
			);
		} catch (cause) {
			if (owned(identity, actorId)) setError(message(cause));
		} finally {
			inFlight.current = false;
			if (alive.current) setPending("");
		}
	}
	const sample = status.data?.sampleProvider || connection?.sample;
	return (
		<>
			<Dialog labelledBy={heading} busy={busy} onClose={onClose}>
				<div className="modal-box max-w-3xl grid gap-5">
					<header className="flex items-start justify-between gap-3">
						<h2 id={heading} className="text-xl font-semibold">
							GitHub connection
						</h2>
						<Button
							className="btn-ghost btn-sm"
							disabled={busy}
							onClick={onClose}
						>
							Close GitHub connection
						</Button>
					</header>
					{sample && <Notice tone="info">Sample GitHub provider</Notice>}
					<p>These controls do not create or update GitHub issues.</p>
					{error && <Notice>{error}</Notice>}
					{notice && <Notice tone="success">{notice}</Notice>}
					{status.isPending && <Loading label="Loading GitHub App status" />}
					{status.isError && (
						<Notice>
							<span>
								Could not load GitHub App status: {status.error.message}
							</span>
							<Button
								className="btn-ghost btn-sm"
								onClick={() => void status.refetch()}
							>
								Retry App status
							</Button>
						</Notice>
					)}
					{status.data?.configured === false && (
						<Notice tone="info">
							GitHub App is not configured. Ask a workspace administrator to
							configure the server before connecting a repository.
						</Notice>
					)}
					{connectionQuery.isPending && (
						<Loading label="Loading GitHub connection" />
					)}
					{connectionQuery.isError && (
						<Notice>
							<span>
								Could not load GitHub connection:{" "}
								{connectionQuery.error.message}
							</span>
							<Button
								className="btn-ghost btn-sm"
								disabled={busy || connectionQuery.isFetching}
								onClick={() => void connectionQuery.refetch()}
							>
								Retry connection
							</Button>
						</Notice>
					)}
					{connectionQuery.isSuccess && connection === null && (
						<p>No GitHub repository connected</p>
					)}
					{connectionQuery.isSuccess && connection && (
						<section
							className="grid gap-3"
							aria-label="Current GitHub repository"
						>
							<h3 className="text-lg font-semibold">
								{connection.repository?.fullName}
							</h3>
							<dl className="grid gap-2 text-sm sm:grid-cols-2">
								<div>
									<dt className="font-medium">App installation</dt>
									<dd>
										{connection.installation?.accountLogin} (
										{connection.installation?.accountType}), installation{" "}
										{connection.installation?.id.toString()}, App{" "}
										{connection.installation?.appId.toString()}
									</dd>
								</div>
								<div>
									<dt className="font-medium">Repository</dt>
									<dd>
										{connection.repository?.fullName} (ID{" "}
										{connection.repository?.id.toString()})
									</dd>
								</div>
								<div>
									<dt className="font-medium">Visibility</dt>
									<dd>{connection.repository?.visibility}</dd>
								</div>
								<div>
									<dt className="font-medium">Status</dt>
									<dd>{connection.status.replaceAll("_", " ")}</dd>
								</div>
								<div>
									<dt className="font-medium">Last checked</dt>
									<dd>{timestamp(connection.checkedAt)}</dd>
								</div>
								<div>
									<dt className="font-medium">Publishing access</dt>
									<dd>
										{connection.publisherIds.length
											? connection.publisherIds.map(memberName).join(", ")
											: "Read-only — no publishers"}
									</dd>
								</div>
							</dl>
							{connection.repository?.htmlUrl.startsWith(
								"https://github.com/",
							) && (
								<a
									className="link w-fit"
									href={connection.repository.htmlUrl}
									target="_blank"
									rel="noreferrer"
								>
									Open repository on GitHub
								</a>
							)}
							{admin && (
								<div className="flex flex-wrap gap-2">
									{connection.status !== "disconnected" && (
										<Button
											className="btn-outline btn-sm"
											disabled={blocked}
											busy={pending === "refresh"}
											onClick={() => {
												const revision = connection.revision;
												void act("refresh", () =>
													refreshGitHubConnection(projectId, revision),
												);
											}}
										>
											Refresh connection
										</Button>
									)}
									{connection.status !== "disconnected" && (
										<Button
											className="btn-outline btn-error btn-sm"
											disabled={blocked}
											onClick={() => setConfirmDisconnect(connection)}
										>
											Disconnect repository
										</Button>
									)}
								</div>
							)}
						</section>
					)}
					{admin && connectionQuery.isSuccess && status.data?.configured && (
						<section
							className="grid gap-3 border-t border-base-300 pt-4"
							aria-label="Select GitHub repository"
						>
							<h3 className="font-semibold">
								{connection
									? "Change or reconnect repository"
									: "Connect a repository"}
							</h3>
							<p className="text-sm">
								Connecting a repository starts with read-only access and clears
								all publishing grants.
							</p>
							<div className="flex flex-wrap gap-3 items-center">
								{status.data.installUrl.startsWith(
									"https://github.com/apps/",
								) && (
									<a
										className="link inline-flex min-h-11 items-center"
										href={status.data.installUrl}
										target="_blank"
										rel="noreferrer"
									>
										Install GitHub App
									</a>
								)}
								<Button
									className="btn-ghost btn-sm"
									disabled={busy || installations.isFetching}
									onClick={() => void installations.refetch()}
								>
									Refresh installations
								</Button>
							</div>
							{installations.isPending && (
								<Loading label="Loading GitHub installations" />
							)}
							{installations.isError && (
								<Notice>
									<span>
										Could not load installations: {installations.error.message}
									</span>
									<Button
										className="btn-ghost btn-sm"
										onClick={() => void installations.refetch()}
									>
										Retry installations
									</Button>
								</Notice>
							)}
							{installations.data && (
								<>
									<Field label="GitHub installation">
										{(control) => (
											<select
												{...control}
												className="select select-bordered w-full"
												disabled={blocked}
												value={installationId}
												onChange={(event) => {
													setInstallationId(event.target.value);
													setRepositoryId("");
													setRepositoryPage(1);
												}}
											>
												<option value="">Select an installation</option>
												{installations.data.installations.map((item) => (
													<option
														key={item.id.toString()}
														value={item.id.toString()}
													>
														{item.accountLogin} (installation{" "}
														{item.id.toString()})
														{item.suspended ? " — suspended" : ""}
													</option>
												))}
											</select>
										)}
									</Field>
									{!installations.data.installations.length && (
										<p>No GitHub installations on this page.</p>
									)}
									<div className="flex gap-2">
										<Button
											className="btn-ghost btn-sm"
											disabled={busy || installationPage <= 1}
											onClick={() => {
												setInstallationPage((page) => page - 1);
												setInstallationId("");
												setRepositoryId("");
											}}
										>
											Previous installations
										</Button>
										<Button
											className="btn-ghost btn-sm"
											disabled={busy || !installations.data.nextPage}
											onClick={() => {
												setInstallationPage(installations.data.nextPage);
												setInstallationId("");
												setRepositoryId("");
											}}
										>
											Next installations
										</Button>
									</div>
								</>
							)}
							{installationId && repositories.isPending && (
								<Loading label="Loading GitHub repositories" />
							)}
							{installationId && repositories.isError && (
								<Notice>
									<span>
										Could not load repositories: {repositories.error.message}
									</span>
									<Button
										className="btn-ghost btn-sm"
										onClick={() => void repositories.refetch()}
									>
										Retry repositories
									</Button>
								</Notice>
							)}
							{installationId && repositories.data && (
								<>
									<Field label="GitHub repository">
										{(control) => (
											<select
												{...control}
												className="select select-bordered w-full"
												disabled={blocked}
												value={repositoryId}
												onChange={(event) =>
													setRepositoryId(event.target.value)
												}
											>
												<option value="">Select a repository</option>
												{repositories.data.repositories.map((item) => (
													<option
														key={item.id.toString()}
														value={item.id.toString()}
													>
														{item.fullName} ({item.visibility})
													</option>
												))}
											</select>
										)}
									</Field>
									{!repositories.data.repositories.length && (
										<p>No GitHub repositories on this page.</p>
									)}
									<div className="flex gap-2">
										<Button
											className="btn-ghost btn-sm"
											disabled={busy || repositoryPage <= 1}
											onClick={() => {
												setRepositoryPage((page) => page - 1);
												setRepositoryId("");
											}}
										>
											Previous repositories
										</Button>
										<Button
											className="btn-ghost btn-sm"
											disabled={busy || !repositories.data.nextPage}
											onClick={() => {
												setRepositoryPage(repositories.data.nextPage);
												setRepositoryId("");
											}}
										>
											Next repositories
										</Button>
									</div>
								</>
							)}
							<Button
								className="btn-primary w-fit"
								disabled={
									blocked ||
									!installationId ||
									!repositoryId ||
									installations.isError ||
									repositories.isError
								}
								busy={pending === "connect"}
								onClick={connectSelected}
							>
								Connect repository
							</Button>
						</section>
					)}
					{admin && connectionQuery.isSuccess && connection && draft && (
						<section
							className="grid gap-3 border-t border-base-300 pt-4"
							aria-label="GitHub publishing permissions"
						>
							<h3 className="font-semibold">Publishing access</h3>
							<p>
								Task title, description and open/closed state leave Office
								Office for the selected GitHub repository.{" "}
								{draft.baseline.repository?.visibility === "public"
									? "Public repository issues are visible to everyone."
									: "Issues are visible to the selected repository’s readers and collaborators."}{" "}
								Editing an Office project does not grant GitHub publishing
								permission.
							</p>
							<p className="text-sm">
								Selected repository: {draft.baseline.repository?.fullName} (ID{" "}
								{draft.baseline.repository?.id.toString()}),{" "}
								{draft.baseline.repository?.visibility}. Exported fields:{" "}
								{draft.baseline.outboundFields.join(", ")}.
							</p>
							{stale && (
								<Notice tone="warning">
									The connection changed. Your selections are preserved. Reload
									publishing access before saving.
								</Notice>
							)}
							{connection.status !== "connected" && (
								<Notice tone="info">
									Publishing grants require a verified connected repository.
									Existing grants can still be revoked.
								</Notice>
							)}
							<fieldset
								className="grid gap-2"
								disabled={blocked || stale || connection.status !== "connected"}
							>
								<legend className="font-medium mb-2">
									Members allowed to publish
								</legend>
								{eligible.map((member) => (
									<label
										className="flex min-h-11 items-center gap-2"
										key={member.id}
									>
										<input
											type="checkbox"
											className="checkbox checkbox-sm"
											checked={draft.memberIds.includes(member.id)}
											onChange={(event) => {
												const checked = event.target.checked;
												setDraft((previous) =>
													previous
														? {
																...previous,
																dirty: true,
																memberIds: checked
																	? [...previous.memberIds, member.id]
																	: previous.memberIds.filter(
																			(id) => id !== member.id,
																		),
															}
														: previous,
												);
											}}
										/>
										{member.name} ({member.kind === "agent" ? "AI" : "Human"},{" "}
										{member.role})
									</label>
								))}
								{!eligible.length && (
									<p>No active members have project write permission.</p>
								)}
							</fieldset>
							{draft.memberIds
								.filter((id) => !eligible.some((member) => member.id === id))
								.map((id) => (
									<p key={id}>
										Existing publisher unavailable for selection:{" "}
										{memberName(id)}. Revoke all publishing access to clear it.
									</p>
								))}
							<div className="flex flex-wrap gap-2">
								<Button
									className="btn-primary"
									disabled={
										blocked ||
										stale ||
										connection.status !== "connected" ||
										!status.data?.configured ||
										!draft.dirty
									}
									busy={pending === "publishers"}
									onClick={() => savePublishers()}
								>
									Save publishing access
								</Button>
								<Button
									className="btn-outline"
									disabled={blocked || !connection.publisherIds.length}
									onClick={() => savePublishers(true)}
								>
									Revoke all publishing access
								</Button>
								<Button
									className="btn-ghost"
									disabled={busy}
									onClick={() => void reloadPublishing()}
								>
									Reload publishing access
								</Button>
							</div>
						</section>
					)}
					<section
						className="grid gap-3 border-t border-base-300 pt-4"
						aria-label="GitHub connection audit"
					>
						<h3 className="font-semibold">Connection audit</h3>
						{audit.isPending && <Loading label="Loading GitHub audit" />}
						{audit.isError && (
							<Notice>
								<span>Could not load GitHub audit: {audit.error.message}</span>
								<Button
									className="btn-ghost btn-sm"
									onClick={() => void audit.refetch()}
								>
									Retry audit
								</Button>
							</Notice>
						)}
						{audit.isSuccess && (
							<>
								{audit.data.entries.length ? (
									<ol className="grid gap-3">
										{audit.data.entries.map((entry) => (
											<li key={entry.id} className="text-sm">
												<strong>
													{entry.action.replaceAll("_", " ")}:{" "}
													{entry.outcome.replaceAll("_", " ")}
												</strong>
												<p>
													{timestamp(entry.occurredAt)} —{" "}
													{memberName(entry.actorId)} ({entry.actorKind}),
													revision {entry.connectionRevision}
												</p>
												<p>
													Installation {entry.installationId.toString()},
													repository {entry.repositoryId.toString()}
													{entry.providerStatus
														? `, provider status ${entry.providerStatus}`
														: ""}
												</p>
											</li>
										))}
									</ol>
								) : (
									<p>No GitHub audit entries on this page.</p>
								)}
								<div className="flex flex-wrap items-center gap-2">
									<span className="text-sm">
										{audit.data.totalCount} audit entries
									</span>
									<Button
										className="btn-ghost btn-sm"
										disabled={!auditOffset}
										onClick={() =>
											setAuditOffset((offset) => Math.max(0, offset - 25))
										}
									>
										Previous audit entries
									</Button>
									<Button
										className="btn-ghost btn-sm"
										disabled={!audit.data.nextOffset}
										onClick={() => setAuditOffset(audit.data.nextOffset)}
									>
										Next audit entries
									</Button>
								</div>
							</>
						)}
					</section>
				</div>
			</Dialog>
			{confirmDisconnect && admin && connection && (
				<Dialog
					labelledBy={confirmHeading}
					busy={busy}
					onClose={() => setConfirmDisconnect(null)}
				>
					<div className="modal-box grid gap-4">
						<h2 className="text-xl font-semibold" id={confirmHeading}>
							Disconnect GitHub repository?
						</h2>
						<p>
							Disconnecting blocks new and queued writes to this repository.
							Existing GitHub issues will not be deleted.
						</p>
						<div className="flex flex-wrap gap-2">
							<Button
								className="btn-error"
								disabled={blocked}
								busy={pending === "disconnect"}
								onClick={() => {
									const revision = confirmDisconnect.revision;
									void act("disconnect", () =>
										disconnectGitHubRepository(projectId, revision),
									);
								}}
							>
								Confirm disconnect
							</Button>
							<Button
								disabled={busy}
								onClick={() => setConfirmDisconnect(null)}
							>
								Cancel disconnect
							</Button>
						</div>
					</div>
				</Dialog>
			)}
		</>
	);
}
