import type { Workspace } from "../api";
import "./social.css";

export type ChannelsProps = {
	connections: Workspace["connections"];
	selectedId?: string;
	onOpen: (connection: Workspace["connections"][number]) => void;
};

/** Shows the server's channel records and state; connection actions belong elsewhere. */
export default function Channels({
	connections,
	selectedId,
	onOpen,
}: ChannelsProps) {
	return (
		<section className="social-channels" aria-label="Social channels">
			<h2 className="social-section-title">Social channels</h2>
			{connections.length ? (
				<ul className="social-channel-list">
					{connections.map((connection) => {
						const selected = connection.id === selectedId;
						return (
							<li className="social-channel-item" key={connection.id}>
								<div
									className={`social-channel-open office-summary${selected ? " is-selected" : ""}`}
								>
									<button
										type="button"
										className="social-channel-name office-summary-action text-left"
										aria-label={`Open channel: ${connection.name}`}
										aria-current={selected ? "true" : undefined}
										onClick={() => onOpen(connection)}
									>
										{connection.name}
									</button>
									<span className="social-channel-platform">
										{connection.platform}
									</span>
									<span className="social-channel-state">
										<span className="social-channel-status">
											{connection.status}
										</span>
										{connection.demo && (
											<span className="badge badge-info badge-outline social-sample-badge">
												Demo channel
											</span>
										)}
									</span>
								</div>
							</li>
						);
					})}
				</ul>
			) : (
				<p className="social-channel-empty">
					No social channels are connected. Account connections are unavailable.
				</p>
			)}
		</section>
	);
}
