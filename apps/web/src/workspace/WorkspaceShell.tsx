import { Link, useRouterState } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useState } from "react";
import ActionIcon from "../ActionIcon";
import type { Member } from "../api";
import MemberAvatar, { memberInitials } from "../MemberAvatar";
import { Button } from "../ui/controls";
import { Dialog } from "../ui/Dialog";
import { Menu } from "../ui/Menu";
import { type CommandItem, CommandMenu } from "./CommandMenu";
import { type Section, type SectionId, sectionTitles } from "./navigation";
import "./workspace.css";

function Navigation({
	items,
	current,
	onNavigate,
}: {
	items: readonly Section[];
	current: SectionId;
	onNavigate: () => void;
}) {
	const hash = useRouterState({ select: (state) => state.location.hash });
	const settings = items.find((item) => item.id === "settings");
	function link(item: Section) {
		const active = current === item.id;
		return (
			<Link
				key={item.id}
				to={item.path}
				search={active ? (previous) => previous : {}}
				hash={active ? hash : ""}
				resetScroll={!active}
				activeOptions={{ exact: true, includeSearch: false }}
				onClick={onNavigate}
				className="workspace-nav-link"
			>
				<ActionIcon name={item.icon} size={18} />
				<span>{item.label}</span>
			</Link>
		);
	}
	return (
		<nav aria-label="Workspace" className="workspace-nav">
			<div className="workspace-nav-sections">
				{items
					.filter((item) => item.id !== "settings" && item.id !== "roles")
					.map(link)}
			</div>
			{settings && (
				<div className="workspace-nav-settings">{link(settings)}</div>
			)}
		</nav>
	);
}

/** Presentation and transient overlays only; App owns sessions, permissions and writes. */
export function WorkspaceShell({
	current,
	sections,
	workspaceName,
	sample,
	member,
	commands,
	notifications,
	primaryAction,
	onSettings,
	onSignOut,
	children,
}: {
	current: SectionId;
	sections: readonly Section[];
	workspaceName: string;
	sample: boolean;
	member: Member;
	commands: readonly CommandItem[];
	notifications: ReactNode;
	primaryAction?: ReactNode;
	onSettings: () => void;
	onSignOut: () => void;
	children: ReactNode;
}) {
	const [navigationOpen, setNavigationOpen] = useState(false);
	const [commandsOpen, setCommandsOpen] = useState(false);
	const navigationId = useId();
	useEffect(() => {
		function shortcut(event: KeyboardEvent) {
			if (
				event.defaultPrevented ||
				event.isComposing ||
				event.repeat ||
				event.altKey ||
				event.shiftKey ||
				!(event.metaKey || event.ctrlKey) ||
				event.key.toLowerCase() !== "k"
			)
				return;
			const target = event.target;
			if (
				target instanceof Element &&
				target.closest(
					'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
				)
			)
				return;
			if (document.querySelector("dialog:modal")) return;
			event.preventDefault();
			setCommandsOpen(true);
		}
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	}, []);
	useEffect(() => {
		const desktop = matchMedia("(min-width: 721px)");
		function resize() {
			if (desktop.matches) setNavigationOpen(false);
		}
		desktop.addEventListener("change", resize);
		return () => desktop.removeEventListener("change", resize);
	}, []);
	const closeNavigation = () => setNavigationOpen(false);
	const identity = (
		<div className="workspace-identity">
			<span className="workspace-mark" aria-hidden="true">
				oo
			</span>
			<div>
				<span className="workspace-brand">Office Office</span>
				<strong title={workspaceName}>{workspaceName}</strong>
			</div>
		</div>
	);
	const account = (
		<div className="workspace-person">
			<MemberAvatar
				name={member.name}
				avatarUrl={member.avatarUrl}
				avatarFileId={member.avatarFileId}
				className="size-8"
			/>
			<div className="workspace-person-label">
				<strong>{member.name}</strong>
				<span>{member.role}</span>
			</div>
			<Button
				className="btn-ghost btn-square btn-sm"
				title="Sign out"
				aria-label="Sign out"
				onClick={onSignOut}
			>
				<ActionIcon name="logout" />
			</Button>
		</div>
	);
	return (
		<div className="workspace-shell">
			<a href="#workspace-content" className="workspace-skip">
				Skip to content
			</a>
			<aside aria-label="Workspace sidebar" className="workspace-sidebar">
				{identity}
				<Navigation
					items={sections}
					current={current}
					onNavigate={closeNavigation}
				/>
				{account}
			</aside>
			<div className="workspace-body">
				<header className="workspace-header">
					<Button
						className="workspace-navigation-toggle btn-ghost btn-square btn-sm"
						aria-label="Open navigation"
						title="Open navigation"
						aria-expanded={navigationOpen}
						aria-controls={navigationId}
						onClick={() => setNavigationOpen(true)}
					>
						<ActionIcon name="menu" />
					</Button>
					<div className="workspace-heading">
						<h1>{sectionTitles[current]}</h1>
						{sample && (
							<span className="workspace-sample">Sample workspace</span>
						)}
					</div>
					<div className="workspace-header-tools">
						{primaryAction && (
							<div className="workspace-primary-action">{primaryAction}</div>
						)}
						<Button
							className="btn-ghost btn-square btn-sm"
							title="Open commands (Mod+K)"
							aria-label="Open commands"
							aria-keyshortcuts="Control+K Meta+K"
							onClick={() => setCommandsOpen(true)}
						>
							<ActionIcon name="search" />
						</Button>
						{notifications}
						<Menu
							label="Account menu"
							triggerLabel={`Account menu: ${memberInitials(member.name)}`}
							triggerClassName="btn btn-ghost btn-circle btn-sm"
							trigger={
								<MemberAvatar
									name={member.name}
									avatarUrl={member.avatarUrl}
									avatarFileId={member.avatarFileId}
									className="size-7"
								/>
							}
							items={[
								{ id: "settings", label: "Settings", onSelect: onSettings },
								{ id: "sign-out", label: "Sign out", onSelect: onSignOut },
							]}
						/>
					</div>
				</header>
				<main
					id="workspace-content"
					tabIndex={-1}
					className="workspace-content"
				>
					{primaryAction && (
						<div className="workspace-mobile-action">{primaryAction}</div>
					)}
					{children}
				</main>
			</div>
			{navigationOpen && (
				<Dialog
					labelledBy={`${navigationId}-title`}
					onClose={closeNavigation}
					className="workspace-navigation-dialog"
				>
					<div
						id={navigationId}
						className="modal-box workspace-navigation-sheet"
					>
						<div className="workspace-sheet-heading">
							<h2 id={`${navigationId}-title`}>Workspace navigation</h2>
							<Button
								className="btn-ghost btn-square btn-sm"
								aria-label="Close navigation"
								title="Close navigation"
								onClick={closeNavigation}
							>
								<ActionIcon name="close" />
							</Button>
						</div>
						{identity}
						<Navigation
							items={sections}
							current={current}
							onNavigate={closeNavigation}
						/>
						{account}
					</div>
				</Dialog>
			)}
			{commandsOpen && (
				<CommandMenu items={commands} onClose={() => setCommandsOpen(false)} />
			)}
		</div>
	);
}
