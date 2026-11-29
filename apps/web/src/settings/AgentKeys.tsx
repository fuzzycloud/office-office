import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import {
	type AgentKey,
	listAgentKeys,
	revokeAgentKey,
	rotateAgentKey,
	type Workspace,
} from "../api";
import { requireCurrentSession, sessionIdentity } from "../api/browser";
import { useSourceAnchor } from "../SourceLink";
import { Button } from "../ui/controls";
import { Loading, Notice } from "../ui/feedback";
import "./agent-keys.css";

type Props = {
	workspace: Workspace;
	canManage: boolean;
	readError?: string;
	credentialBusy?: boolean;
	onRevealSecret: (secret: string, identity: string) => void;
	onRotateSelf?: () => Promise<void>;
};
const errorMessage = (cause: unknown) =>
	cause instanceof Error ? cause.message : "The key request failed.";
const activeKey = (key: AgentKey) =>
	!key.revoked && Number(key.expiresAt) * 1000 > Date.now();

/** Metadata stays cached; one-time rotation secrets go directly to the session-owned dialog. */
export default function AgentKeys({
	workspace,
	canManage,
	readError,
	credentialBusy,
	onRevealSecret,
	onRotateSelf,
}: Props) {
	const cache = useQueryClient();
	const headingId = useId();
	const allowed = canManage && workspace.currentUser.role === "admin";
	const latest = useRef({ allowed, actorId: workspace.currentUser.id });
	latest.current = { allowed, actorId: workspace.currentUser.id };
	const alive = useRef(true),
		inFlight = useRef(false);
	const [pending, setPending] = useState("");
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	const keys = useQuery({
		queryKey: [
			"agent-keys",
			workspace.currentUser.id,
			workspace.currentUser.role,
		],
		queryFn: () => listAgentKeys(),
		enabled: allowed && !credentialBusy,
		retry: false,
	});
	useSourceAnchor(keys.data);
	function owned(identity: string, actorId: string) {
		return (
			alive.current &&
			latest.current.allowed &&
			latest.current.actorId === actorId &&
			sessionIdentity() === identity
		);
	}
	async function act(kind: "rotate" | "revoke", id: string) {
		if (inFlight.current || !allowed || readError) return;
		if (
			kind === "rotate" &&
			!workspace.members.some(
				(member) =>
					member.id === id &&
					member.kind === "agent" &&
					member.status === "active",
			)
		)
			return;
		if (
			kind === "revoke" &&
			!keys.data?.keys.some((key) => key.id === id && activeKey(key))
		)
			return;
		const identity = sessionIdentity(),
			actorId = workspace.currentUser.id;
		inFlight.current = true;
		setPending(`${kind}:${id}`);
		setError("");
		setNotice("");
		let confirmed = false;
		try {
			if (kind === "rotate" && id === actorId && onRotateSelf) {
				// Root owns the credential transition and receipt publication for self-rotation.
				await onRotateSelf();
				return;
			}
			if (kind === "rotate") {
				const receipt = await rotateAgentKey(id);
				requireCurrentSession(identity);
				if (!owned(identity, actorId)) return;
				confirmed = true;
				onRevealSecret(receipt.secret, identity);
				// Reading with an AI credential just revoked by self-rotation can erase its
				// one-time receipt. Preserve the legacy policy when no root transition is supplied.
				if (id === actorId) return;
			} else {
				await revokeAgentKey(id);
				requireCurrentSession(identity);
				if (!owned(identity, actorId)) return;
				confirmed = true;
			}
			if (!owned(identity, actorId)) return;
			await cache.invalidateQueries({ queryKey: ["agent-keys", actorId] });
			requireCurrentSession(identity);
			if (owned(identity, actorId))
				setNotice(
					kind === "revoke"
						? "Key revoked."
						: "Key rotated. Copy its one-time secret before closing the dialog.",
				);
		} catch (cause) {
			if (owned(identity, actorId))
				setError(
					confirmed
						? `The key change was confirmed, but metadata could not be refreshed. ${errorMessage(cause)}`
						: kind === "rotate"
							? `${errorMessage(cause)} A key may already have been replaced. Its secret cannot be recovered here. Another explicit rotation replaces prior keys; it is not a retry of this receipt.`
							: `${errorMessage(cause)} Refresh the key list to check its status before trying again.`,
				);
		} finally {
			inFlight.current = false;
			if (alive.current) setPending("");
		}
	}
	if (!allowed) return null;
	const agents = workspace.members.filter((member) => member.kind === "agent");
	const disabled = !!pending || !!readError;
	return (
		<section className="office-agent-keys" aria-labelledby={headingId}>
			<header>
				<h2 id={headingId}>AI access keys</h2>
				<p>
					Keys inherit their AI user’s role. Rotating replaces prior keys; the
					new secret is shown once.
				</p>
			</header>
			{readError && (
				<Notice>{readError} Refresh the workspace before changing keys.</Notice>
			)}
			{error && <Notice>{error}</Notice>}
			{notice && <Notice tone="success">{notice}</Notice>}
			<div className="office-key-members">
				{agents.length ? (
					agents.map((member) => (
						<div className="office-key-row" key={member.id}>
							<div>
								<strong>{member.name}</strong>
								<p>
									Role: {member.role} · {member.status}
								</p>
							</div>
							{member.status === "active" && (
								<Button
									className="btn-outline btn-sm"
									disabled={disabled}
									busy={pending === `rotate:${member.id}`}
									onClick={() => void act("rotate", member.id)}
								>
									Rotate key
								</Button>
							)}
						</div>
					))
				) : (
					<p className="office-key-muted">
						Create an AI user in Team to issue its first key.
					</p>
				)}
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3>Existing keys</h3>
				{!keys.isError && (
					<Button
						className="btn-ghost btn-sm"
						disabled={!!pending || keys.isFetching}
						onClick={() => void keys.refetch()}
					>
						Refresh agent keys
					</Button>
				)}
			</div>
			{keys.isPending && <Loading label="Loading keys" />}
			{keys.isError && (
				<Notice>
					<span>Could not load agent keys: {keys.error.message}</span>
					<Button
						className="btn-ghost btn-sm"
						disabled={!!pending || keys.isFetching}
						onClick={() => void keys.refetch()}
					>
						Retry agent keys
					</Button>
				</Notice>
			)}
			{keys.data && (
				<div className="office-key-list">
					{keys.data.keys.length ? (
						keys.data.keys.map((key) => (
							<article
								className="office-key-row"
								key={key.id}
								id={`source-agent_key-${key.id}`}
							>
								<div>
									<strong>{key.name}</strong>
									<p>
										AI user:{" "}
										{workspace.members.find(
											(member) => member.id === key.memberId,
										)?.name || "AI user unavailable"}
									</p>
									<p className="office-key-muted">
										{key.revoked
											? "Revoked"
											: !activeKey(key)
												? "Expired"
												: `Active · expires ${new Date(Number(key.expiresAt) * 1000).toLocaleDateString()}`}
									</p>
								</div>
								{activeKey(key) && (
									<Button
										className="btn-outline btn-error btn-sm"
										disabled={disabled}
										busy={pending === `revoke:${key.id}`}
										onClick={() => void act("revoke", key.id)}
									>
										Revoke
									</Button>
								)}
							</article>
						))
					) : (
						<p className="office-key-muted">No agent keys have been created.</p>
					)}
				</div>
			)}
		</section>
	);
}
