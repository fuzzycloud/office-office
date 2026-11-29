import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Link,
	useMatches,
	useNavigate,
	useSearch,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import * as v from "valibot";
import ActionIcon from "./ActionIcon";
import {
	bootstrapAdmin,
	type Customer,
	getSetupStatus,
	getWorkspace,
	listAgentKeys,
	listRoles,
	login,
	logout,
	type Member,
	recoverBrowserSession,
	revokeAgentKey,
	rotateAgentKey,
	type ScheduledPost,
	saveCustomer,
	saveMember,
	savePost,
	saveProfile,
	saveSettings,
	sessionChangedEvent,
	sessionExpiredMessage,
	type Workspace,
} from "./api";
import Files from "./Files";
import CustomerWorkspace from "./customers/Workspace";
import { customerSearch } from "./customers/search";
import Home from "./home/Home";
import NotificationBell from "./NotificationBell";
import Notifications from "./Notifications";
import { attentionSearch } from "./notifications/search";
import ProjectWorkspace from "./projects/ProjectWorkspace";
import { projectSearch } from "./projects/search";
import SelfProfileEditor from "./profile/SelfProfileEditor";
import RecordEditor, {
	type RecordDraft as RecordEditorDraft,
} from "./records/RecordDialog";
import Reports from "./reports/Workspace";
import { useSourceAnchor } from "./SourceLink";
import TeamWorkspace from "./team/Workspace";
import { matchesMemberQuery, teamSearch } from "./team/search";
import { Button } from "./ui/controls";
import { Dialog } from "./ui/Dialog";
import { Empty, Loading, Notice } from "./ui/feedback";
import { TabPanel, Tabs } from "./ui/Tabs";
import type { CommandItem } from "./workspace/CommandMenu";
import {
	type SectionId as Page,
	pagePaths,
	pathPages,
	sections,
} from "./workspace/navigation";
import { WorkspaceShell } from "./workspace/WorkspaceShell";

type SaveInput =
	| { kind: "member"; value: Member }
	| { kind: "customer"; value: Customer }
	| { kind: "post"; value: ScheduledPost }
	| { kind: "settings"; value: Workspace["settings"] };
type RecordKind = "member" | "customer" | "post";
const themes = [
	"light",
	"dark",
	"cupcake",
	"bumblebee",
	"emerald",
	"corporate",
	"synthwave",
	"retro",
	"cyberpunk",
	"valentine",
	"halloween",
	"garden",
	"forest",
	"aqua",
	"lofi",
	"pastel",
	"fantasy",
	"wireframe",
	"black",
	"luxury",
	"dracula",
	"cmyk",
	"autumn",
	"business",
	"acid",
	"lemonade",
	"night",
	"coffee",
	"winter",
	"dim",
	"nord",
	"sunset",
	"caramellatte",
	"abyss",
	"silk",
];
const tokenKey = "office-office-session";
const initialTheme = localStorage.getItem("office-office-theme") || "light";
const dateText = (value?: string) => {
	if (!value) return "No date";
	const date = new Date(value + (value.length === 10 ? "T12:00:00" : ""));
	return Number.isNaN(date.getTime())
		? "Date unavailable"
		: new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
};
export default function App() {
	const matchedPath = useMatches({
		select: (matches) => matches.at(-1)?.fullPath,
	});
	const page = pathPages[matchedPath ?? ""] ?? "overview";
	const routerNavigate = useNavigate();
	const routeSearch = useSearch({ strict: false }) as Record<string, unknown>;
	const customerContext =
		page === "customers" ? customerSearch(routeSearch) : undefined;
	const teamContext = page === "team" ? teamSearch(routeSearch) : undefined;
	const profileTitle = useId();
	const [profileBusy, setProfileBusy] = useState(false);
	const [sessionToken, setSessionToken] = useState(() => {
		const stored = sessionStorage.getItem(tokenKey) || "";
		return stored.startsWith("cookie:") ? "" : stored;
	});
	const [checkingSession, setCheckingSession] = useState(
		() =>
			!sessionStorage.getItem(tokenKey) ||
			!!sessionStorage.getItem(tokenKey)?.startsWith("cookie:"),
	);
	const [sessionNotice, setSessionNotice] = useState("");
	const [recoveryError, setRecoveryError] = useState("");
	const [recoveryAttempt, setRecoveryAttempt] = useState(0);
	const [signOutError, setSignOutError] = useState("");
	const [theme, setTheme] = useState(initialTheme);
	const [dialog, setDialog] = useState<null | "post">(null);
	const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
	const [secretToReveal, setSecretToReveal] = useState("");
	const queryClient = useQueryClient();
	useEffect(() => {
		let active = true;
		let recoveryVersion = 0;
		const recover = async () => {
			const version = ++recoveryVersion;
			setCheckingSession(true);
			setRecoveryError("");
			try {
				const hadCookieSession = sessionStorage
					.getItem(tokenKey)
					?.startsWith("cookie:");
				const token = await recoverBrowserSession();
				if (active && version === recoveryVersion) {
					setSessionToken(token);
					if (!token && hadCookieSession)
						setSessionNotice(sessionExpiredMessage);
				}
			} catch (error) {
				if (active && version === recoveryVersion)
					setRecoveryError(
						error instanceof Error
							? error.message
							: "Could not check your session.",
					);
			} finally {
				if (active && version === recoveryVersion) setCheckingSession(false);
			}
		};
		const changed = (event: Event) => {
			recoveryVersion++;
			setSessionToken("");
			setSecretToReveal("");
			void queryClient.cancelQueries();
			queryClient.clear();
			if ((event as CustomEvent<string>).detail === "expired") {
				setCheckingSession(false);
				setSessionNotice(sessionExpiredMessage);
			} else {
				setSessionNotice(
					"Your account session changed in another tab. Sign in again if needed.",
				);
				setDialog(null);
				setEditing(null);
				void recover();
			}
		};
		window.addEventListener(sessionChangedEvent, changed);
		const stored = sessionStorage.getItem(tokenKey);
		if (!stored || stored.startsWith("cookie:")) void recover();
		return () => {
			active = false;
			window.removeEventListener(sessionChangedEvent, changed);
		};
	}, [queryClient, recoveryAttempt]);
	const setup = useQuery({
		queryKey: ["setup"],
		queryFn: () => getSetupStatus(),
		retry: false,
	});
	const workspace = useQuery({
		queryKey: ["workspace"],
		queryFn: () => getWorkspace(),
		enabled: !!sessionToken && !checkingSession,
		retry: false,
	});
	const sessionMutation = useMutation({
		mutationFn: async (
			payload:
				| { mode: "login"; email: string; password: string }
				| {
						mode: "setup";
						name: string;
						email: string;
						password: string;
						workspaceName: string;
						loadDemoData: boolean;
				  },
		) =>
			payload.mode === "login"
				? login(payload.email, payload.password)
				: bootstrapAdmin(payload),
		onSuccess: (session) => {
			setDialog(null);
			setEditing(null);
			setSecretToReveal("");
			setSignOutError("");
			setSessionNotice("");
			setRecoveryError("");
			setCheckingSession(false);
			queryClient.clear();
			setSessionToken(session.sessionId);
		},
	});
	const data = workspace.data;
	useEffect(() => {
		if (
			data?.settings.defaultTheme &&
			!localStorage.getItem("office-office-theme")
		) {
			setTheme(data.settings.defaultTheme);
			document.documentElement.dataset.theme = data.settings.defaultTheme;
		}
	}, [data?.settings.defaultTheme]);
	const me = data?.currentUser;
	const canManageTeam = me?.role === "admin";
	const canWrite = (area: string) =>
		!!data?.permissions.includes(`${area}:write`);
	const canView = (area: Page) =>
		area === "overview" ||
		area === "settings" ||
		area === "roles" ||
		area === "notifications" ||
		(area === "files" &&
			["projects:read", "reports:read"].some((permission) =>
				data?.permissions.includes(permission),
			)) ||
		(area === "team" && me?.role === "admin") ||
		!!data?.permissions.includes(`${area}:read`);
	const navigate = (next: Page) => {
		if (canView(next) && next !== page) {
			void routerNavigate({ to: pagePaths[next] });
		}
	};
	useEffect(() => {
		document.documentElement.dataset.theme = theme;
	}, [theme]);
	function updateTheme(value: string) {
		setTheme(value);
		localStorage.setItem("office-office-theme", value);
		document.documentElement.dataset.theme = value;
	}
	async function signOut() {
		const token = sessionStorage.getItem(tokenKey);
		setSignOutError("");
		try {
			await logout();
		} catch (error) {
			if (token !== sessionStorage.getItem(tokenKey)) return;
			setSignOutError(
				error instanceof Error
					? error.message
					: "Could not sign out. Try again.",
			);
			return;
		}
		setSessionToken("");
		setSessionNotice("");
		void routerNavigate({ to: "/" });
		setDialog(null);
		setEditing(null);
		setSecretToReveal("");
		void queryClient.cancelQueries();
		queryClient.clear();
	}
	function edit(kind: RecordKind | "project" | "notification", item?: object) {
		mutation.reset();
		if (kind === "member") {
			const id = item && "id" in item ? String(item.id) : undefined;
			void routerNavigate({
				to: "/team",
				search: (previous) => ({
					...(page === "team" ? teamSearch(previous) : {}),
					...(id ? { sourceKind: "member", sourceId: id } : {}),
					create: id ? undefined : "member",
					edit: id ? "member" : undefined,
				}),
				resetScroll: false,
			});
			return;
		}
		if (kind === "customer") {
			const id = item && "id" in item ? String(item.id) : undefined;
			void routerNavigate({
				to: "/customers",
				search: (previous) => ({
					...(page === "customers" ? customerSearch(previous) : {}),
					...(id ? { sourceKind: "customer", sourceId: id } : {}),
					create: id ? undefined : "customer",
					edit: id ? "customer" : undefined,
				}),
				resetScroll: false,
			});
			return;
		}
		if (kind === "notification") {
			void routerNavigate({
				to: "/notifications",
				search: (previous) =>
					page === "notifications"
						? { ...attentionSearch(previous), compose: "notification" as const }
						: { compose: "notification" as const },
				resetScroll: false,
			});
			return;
		}
		if (kind === "project") {
			void routerNavigate({
				to: "/projects",
				search: (previous) =>
					page === "projects"
						? { ...projectSearch(previous), create: "project" as const }
						: { create: "project" as const, view: "list" as const },
				resetScroll: false,
			});
			return;
		}
		setEditing(item ? { ...item } : null);
		setDialog(kind);
	}
	async function refresh() {
		await queryClient.invalidateQueries({ queryKey: ["workspace"] });
	}
	function closeRecordEditor() {
		mutation.reset();
		if (page === "customers")
			void routerNavigate({
				to: "/customers",
				search: (previous) => ({
					...customerSearch(previous),
					create: undefined,
					edit: undefined,
				}),
				replace: true,
				resetScroll: false,
			});
		else if (page === "team")
			void routerNavigate({
				to: "/team",
				search: (previous) => ({
					...teamSearch(previous),
					create: undefined,
					edit: undefined,
				}),
				replace: true,
				resetScroll: false,
			});
		else {
			setDialog(null);
			setEditing(null);
		}
	}
	async function saveSelfProfile(
		bio: string,
		avatarUrl: string,
		avatarFileId: string,
	): Promise<Member> {
		const token = sessionStorage.getItem(tokenKey);
		const memberId = data?.currentUser.id;
		const receipt = await saveProfile(bio, avatarUrl, avatarFileId);
		if (
			!token ||
			token !== sessionStorage.getItem(tokenKey) ||
			receipt.member.id !== memberId
		)
			throw new Error("Your session changed while saving the profile.");
		await queryClient.invalidateQueries({ queryKey: ["workspace"] });
		if (token !== sessionStorage.getItem(tokenKey))
			throw new Error("Your session changed while saving the profile.");
		return receipt.member;
	}
	const mutation = useMutation({
		mutationFn: async (payload: SaveInput) => {
			const token = sessionStorage.getItem(tokenKey);
			const origin = window.location.pathname + window.location.search;
			const result = await (payload.kind === "member"
				? saveMember(payload.value)
				: payload.kind === "customer"
					? saveCustomer(payload.value)
					: payload.kind === "post"
						? savePost(payload.value)
						: saveSettings(payload.value));
			return { result, token, origin };
		},
		onSuccess: async ({ result, token, origin }, submitted) => {
			if (
				!token ||
				token !== sessionToken ||
				token !== sessionStorage.getItem(tokenKey)
			)
				return;
			await refresh();
			if (token !== sessionStorage.getItem(tokenKey)) return;
			const ownsNavigation =
				origin === window.location.pathname + window.location.search;
			if (ownsNavigation) {
				setDialog(null);
				setEditing(null);
			}
			if (
				ownsNavigation &&
				submitted.kind === "customer" &&
				page === "customers" &&
				(customerContext?.create || customerContext?.edit) &&
				"customer" in result &&
				result.customer
			) {
				const customer = result.customer;
				await routerNavigate({
					to: "/customers",
					search: (previous) => {
						const next = customerSearch(previous);
						if (
							next.q &&
							!`${customer.name} ${customer.company} ${customer.email} ${customer.notes}`
								.toLocaleLowerCase()
								.includes(next.q.trim().toLocaleLowerCase())
						)
							next.q = undefined;
						if (next.status && next.status !== customer.status)
							next.status = undefined;
						if (
							next.owner &&
							(next.owner === "unassigned"
								? !!customer.ownerId
								: next.owner !== customer.ownerId)
						)
							next.owner = undefined;
						return {
							...next,
							create: undefined,
							edit: undefined,
							sourceKind: "customer",
							sourceId: customer.id,
							revision: undefined,
						};
					},
					replace: true,
					resetScroll: false,
				});
			}
			if (
				ownsNavigation &&
				submitted.kind === "member" &&
				page === "team" &&
				(teamContext?.create || teamContext?.edit === "member") &&
				"member" in result &&
				result.member
			) {
				const member = result.member;
				await routerNavigate({
					to: "/team",
					search: (previous) => {
						const next = teamSearch(previous);
						if (next.q && !matchesMemberQuery(member, next.q))
							next.q = undefined;
						if (next.status && next.status !== member.status)
							next.status = undefined;
						if (next.kind && next.kind !== (member.kind || "human"))
							next.kind = undefined;
						if (next.role && next.role !== member.role) next.role = undefined;
						return {
							...next,
							create: undefined,
							edit: undefined,
							sourceKind: "member",
							sourceId: member.id,
							revision: undefined,
						};
					},
					replace: true,
					resetScroll: false,
				});
			}
			if (token !== sessionStorage.getItem(tokenKey)) return;
			if (result && "secret" in result && result.secret) {
				setSecretToReveal(result.secret);
			}
		},
	});

	if (setup.isPending || checkingSession)
		return (
			<div className="min-h-screen grid place-items-center">
				<Loading label="Checking workspace" />
			</div>
		);
	if (recoveryError)
		return (
			<FullError
				message={recoveryError}
				retry={() => setRecoveryAttempt((value) => value + 1)}
			/>
		);
	if (setup.isError)
		return (
			<FullError
				message={setup.error.message}
				retry={() => void setup.refetch()}
			/>
		);
	if (setup.data?.needsSetup && !sessionToken)
		return (
			<AuthPage
				mode="setup"
				demoMode={setup.data.demoMode}
				persistentStorage={setup.data.persistentStorage}
				busy={sessionMutation.isPending}
				error={sessionMutation.error?.message || sessionNotice}
				onSubmit={(value) =>
					sessionMutation.mutate({
						mode: "setup",
						name: value.name ?? "",
						workspaceName: value.workspaceName ?? "My office",
						email: value.email,
						password: value.password,
						loadDemoData: value.loadDemoData ?? false,
					})
				}
			/>
		);
	if (!sessionToken)
		return (
			<AuthPage
				mode="login"
				demoMode={setup.data?.demoMode ?? false}
				persistentStorage={setup.data?.persistentStorage ?? false}
				busy={sessionMutation.isPending}
				error={sessionMutation.error?.message || sessionNotice}
				onSubmit={(value) =>
					sessionMutation.mutate({
						mode: "login",
						email: value.email,
						password: value.password,
					})
				}
			/>
		);
	if (workspace.isPending)
		return (
			<div className="min-h-screen grid place-items-center gap-3">
				<Loading label="Opening your office…" />
			</div>
		);
	if (workspace.isError)
		return (
			<FullError
				message={signOutError || workspace.error.message}
				retry={() => void workspace.refetch()}
				signOut={signOut}
			/>
		);
	if (!data || !me) return null;
	if (!canView(page))
		return (
			<main className="grid min-h-screen place-content-center gap-4 bg-base-200 p-6 text-center">
				<h1 className="text-3xl font-semibold">Section unavailable</h1>
				<p className="text-base-content/70">
					Your role cannot open this office section.
				</p>
				<Link to="/" className="btn btn-primary">
					Return to overview
				</Link>
			</main>
		);
	const selectedCustomer =
		customerContext?.sourceKind === "customer"
			? data.customers.find(
					(customer) => customer.id === customerContext.sourceId,
				)
			: undefined;
	const selectedMember =
		teamContext?.sourceKind === "member"
			? data.members.find((member) => member.id === teamContext.sourceId)
			: undefined;
	const recordEditor: {
		kind: RecordKind;
		initial: Record<string, unknown> | null;
	} | null =
		customerContext &&
		canWrite("customers") &&
		(customerContext.create || (customerContext.edit && selectedCustomer))
			? {
					kind: "customer",
					initial: customerContext.create ? null : { ...selectedCustomer },
				}
			: teamContext &&
					canManageTeam &&
					(teamContext.create ||
						(teamContext.edit === "member" && selectedMember))
				? {
						kind: "member",
						initial: teamContext.create ? null : { ...selectedMember },
					}
				: dialog
					? { kind: dialog, initial: editing }
					: null;
	const profileOpen =
		!teamContext?.create &&
		teamContext?.edit === "profile" &&
		selectedMember?.id === me.id;
	const saveRecord = (kind: RecordKind, draft: RecordEditorDraft) => {
		if (kind === "member")
			mutation.mutate({
				kind,
				value: {
					id: draft.id,
					name: draft.name,
					email: draft.email,
					jobTitle: draft.jobTitle,
					department: draft.department,
					bio: draft.bio,
					avatarUrl: draft.avatarUrl.trim(),
					avatarFileId: draft.avatarFileId,
					role: draft.role,
					kind: draft.kind || "human",
					status: draft.status,
					access: [],
					password: draft.password,
				},
			});
		if (kind === "customer")
			mutation.mutate({
				kind,
				value: {
					id: draft.id,
					name: draft.name,
					company: draft.company,
					email: draft.email,
					status: draft.status,
					ownerId: draft.ownerId,
					notes: draft.notes,
				},
			});
		if (kind === "post")
			mutation.mutate({
				kind,
				value: {
					id: draft.id,
					connectionId: draft.connectionId,
					content: draft.content,
					scheduledAt: draft.scheduledAt,
					status: draft.status,
					authorId: draft.authorId,
				},
			});
	};
	const primaryAction =
		page === "team" && canManageTeam ? (
			<Button className="btn-primary btn-sm" onClick={() => edit("member")}>
				<ActionIcon name="plus" />
				Add member
			</Button>
		) : page === "customers" && canWrite("customers") ? (
			<Button className="btn-primary btn-sm" onClick={() => edit("customer")}>
				<ActionIcon name="plus" />
				Add customer
			</Button>
		) : page === "projects" && canWrite("projects") ? (
			<Button className="btn-primary btn-sm" onClick={() => edit("project")}>
				<ActionIcon name="plus" />
				Add project
			</Button>
		) : page === "notifications" && me.role !== "viewer" ? (
			<Button
				className="btn-primary btn-sm"
				onClick={() => edit("notification")}
			>
				<ActionIcon name="plus" />
				Send notification
			</Button>
		) : page === "social" &&
			canWrite("social") &&
			data.connections.length > 0 ? (
			<Button className="btn-primary btn-sm" onClick={() => edit("post")}>
				<ActionIcon name="plus" />
				Compose post
			</Button>
		) : undefined;
	const allowedSections = sections.filter((section) => canView(section.id));
	const commands: CommandItem[] = allowedSections.map((section) => ({
		id: `navigate-${section.id}`,
		label: `Go to ${section.label}`,
		onSelect: () => navigate(section.id),
	}));
	const createCommands: Array<{
		id: RecordKind | "project" | "notification";
		section: Page;
		label: string;
		allowed: boolean;
	}> = [
		{
			id: "member",
			section: "team",
			label: "Add member",
			allowed: canManageTeam,
		},
		{
			id: "customer",
			section: "customers",
			label: "Add customer",
			allowed: canWrite("customers"),
		},
		{
			id: "project",
			section: "projects",
			label: "Add project",
			allowed: canWrite("projects"),
		},
		{
			id: "notification",
			section: "notifications",
			label: "Send notification",
			allowed: me.role !== "viewer",
		},
		{
			id: "post",
			section: "social",
			label: "Compose post",
			allowed: canWrite("social") && data.connections.length > 0,
		},
	];
	for (const command of createCommands) {
		if (command.allowed)
			commands.push({
				id: `create-${command.id}`,
				label: command.label,
				onSelect: () => {
					navigate(command.section);
					edit(command.id);
				},
			});
	}
	return (
		<div data-theme={theme}>
			<WorkspaceShell
				current={page}
				sections={allowedSections}
				workspaceName={data.settings.workspaceName}
				sample={data.demoMode}
				member={me}
				commands={commands}
				notifications={<NotificationBell workspace={data} />}
				primaryAction={primaryAction}
				onSettings={() => navigate("settings")}
				onSignOut={signOut}
			>
				{signOutError && <Notice className="mb-4">{signOutError}</Notice>}
				{mutation.isError && !dialog && (
					<Notice className="mb-4">{mutation.error.message}</Notice>
				)}

				{page === "overview" && <Home workspace={data} canView={canView} />}
				{page === "team" && (
					<TeamWorkspace
						workspace={data}
						canManage={canManageTeam}
						onEdit={(person) => edit("member", person)}
						onEditProfile={() =>
							void routerNavigate({
								to: "/team",
								search: (previous) => ({
									...teamSearch(previous),
									create: undefined,
									edit: "profile",
									sourceKind: "member",
									sourceId: me.id,
								}),
								resetScroll: false,
							})
						}
					/>
				)}
				{page === "roles" && <RolesPage />}
				{page === "notifications" && <Notifications workspace={data} />}
				{page === "files" && <Files workspace={data} />}
				{page === "customers" && (
					<CustomerWorkspace
						workspace={data}
						canEdit={canWrite("customers")}
						onEdit={(item) => edit("customer", item)}
						onAdd={() => edit("customer")}
					/>
				)}
				{page === "projects" && (
					<ProjectWorkspace
						workspace={data}
						canEdit={canWrite("projects")}
						canReadReports={canView("reports")}
					/>
				)}
				{page === "social" && (
					<Social
						items={data.posts}
						connections={data.connections}
						demoMode={data.demoMode}
						persistentStorage={data.persistentStorage}
						canEdit={canWrite("social")}
						onEdit={(item) => edit("post", item)}
						onAdd={() => edit("post")}
					/>
				)}
				{page === "reports" && (
					<Reports
						canEdit={canWrite("reports")}
						currentUser={me}
						members={data.members}
						projects={data.projects}
						tasks={data.tasks}
					/>
				)}
				{page === "settings" && (
					<Settings
						data={data}
						members={data.members}
						demoMode={data.demoMode}
						persistentStorage={data.persistentStorage}
						canManage={canManageTeam}
						theme={theme}
						onTheme={updateTheme}
						onSave={(value) => mutation.mutate({ kind: "settings", value })}
						onSaveProfile={saveSelfProfile}
						onSecret={(secret, token) => {
							if (
								token &&
								token === sessionToken &&
								token === sessionStorage.getItem(tokenKey)
							) {
								setSecretToReveal(secret);
							}
						}}
					/>
				)}
			</WorkspaceShell>

			{recordEditor && (
				<RecordEditor
					key={`${recordEditor.kind}:${recordEditor.initial?.id ?? "new"}`}
					kind={recordEditor.kind}
					initial={recordEditor.initial}
					data={data}
					busy={mutation.isPending}
					error={mutation.isError ? mutation.error.message : undefined}
					onClose={closeRecordEditor}
					onSubmit={(value) => saveRecord(recordEditor.kind, value)}
				/>
			)}
			{profileOpen && (
				<Dialog
					labelledBy={profileTitle}
					busy={profileBusy}
					onClose={closeRecordEditor}
				>
					<div className="modal-box max-w-2xl">
						<h2 id={profileTitle} className="mb-4 text-xl font-semibold">
							Edit my profile
						</h2>
						<SelfProfileEditor
							key={me.id}
							member={me}
							onSave={saveSelfProfile}
							onClose={closeRecordEditor}
							onBusyChange={setProfileBusy}
						/>
					</div>
				</Dialog>
			)}
			{secretToReveal && (
				<SecretReveal
					secret={secretToReveal}
					onClose={() => setSecretToReveal("")}
				/>
			)}
		</div>
	);
}

function SecretReveal({
	secret,
	onClose,
}: {
	secret: string;
	onClose: () => void;
}) {
	const [copyError, setCopyError] = useState("");
	return (
		<Dialog labelledBy="created-key-title" onClose={onClose}>
			<div className="modal-box max-w-2xl">
				<h2 id="created-key-title" className="text-xl font-semibold">
					Copy your new key
				</h2>
				<p className="mt-2 text-sm text-base-content/70">
					This secret is shown once. Store it in your agent’s secret manager
					before closing this window.
				</p>
				<div className="secret-field">
					<code>{secret}</code>
					<button
						className="btn btn-secondary btn-sm"
						autoFocus
						onClick={async () => {
							setCopyError("");
							try {
								await navigator.clipboard.writeText(secret);
							} catch {
								setCopyError(
									"Clipboard access failed. Select and copy the key above.",
								);
							}
						}}
					>
						<ActionIcon name="copy" />
						Copy key
					</button>
				</div>
				{copyError && (
					<p role="alert" className="mt-2 text-sm text-error">
						{copyError}
					</p>
				)}
				<div className="alert mt-4 border border-info/20 bg-info/10 text-sm">
					<ActionIcon name="key" />
					<span>
						Use this key as the bearer credential for your MCP client. Access
						follows the AI user’s role. Do not put the key in browser storage or
						source control.
					</span>
				</div>
				<div className="modal-action">
					<button className="btn btn-primary" onClick={onClose}>
						<ActionIcon name="check" />
						Done
					</button>
				</div>
			</div>
		</Dialog>
	);
}

function FullError({
	message,
	retry,
	signOut,
}: {
	message: string;
	retry: () => void;
	signOut?: () => void;
}) {
	return (
		<main className="grid min-h-screen place-items-center p-5">
			<section className="card w-full max-w-lg border border-base-300 bg-base-100 shadow">
				<div className="card-body items-center text-center">
					<ActionIcon name="alert" size={32} />
					<h1 className="card-title">We couldn’t open the workspace</h1>
					<p className="text-base-content/70">{message}</p>
					<div className="card-actions mt-2">
						<button className="btn btn-primary" onClick={retry}>
							Try again
						</button>
						{signOut && (
							<button className="btn btn-ghost" onClick={signOut}>
								Back to sign in
							</button>
						)}
					</div>
				</div>
			</section>
		</main>
	);
}

function AuthPage({
	mode,
	demoMode,
	persistentStorage,
	busy,
	error,
	onSubmit,
}: {
	mode: "setup" | "login";
	demoMode: boolean;
	persistentStorage: boolean;
	busy: boolean;
	error?: string;
	onSubmit: (value: {
		name?: string;
		email: string;
		password: string;
		workspaceName?: string;
		loadDemoData?: boolean;
	}) => void;
}) {
	const [formError, setFormError] = useState("");
	const [loadDemoData, setLoadDemoData] = useState(demoMode);
	const form = useForm({
		defaultValues: {
			name: "",
			workspaceName: "My office",
			email: "",
			password: "",
			confirm: "",
		},
		onSubmit: async ({ value }) => {
			if (mode === "setup" && value.password !== value.confirm) {
				setFormError("Passwords do not match.");
				return;
			}
			setFormError("");
			onSubmit(mode === "setup" ? { ...value, loadDemoData } : value);
		},
	});
	const field = (
		name: "name" | "workspaceName" | "email" | "password" | "confirm",
		label: string,
		type = "text",
		required = true,
	) => (
		<form.Field
			key={name}
			name={name}
			validators={{
				onBlur: ({ value }) => {
					if (name === "email") {
						const result = v.safeParse(v.pipe(v.string(), v.email()), value);
						return result.success ? undefined : "Enter a valid email address.";
					}
					const minimum =
						name === "password" || name === "confirm"
							? mode === "setup"
								? 12
								: 1
							: required
								? 1
								: 0;
					const result = v.safeParse(
						v.pipe(v.string(), v.minLength(minimum), v.maxLength(160)),
						value,
					);
					return result.success
						? undefined
						: name === "password" || name === "confirm"
							? "Use at least 12 characters."
							: "This field is required.";
				},
			}}
		>
			{(f) => (
				<label className="form-control w-full">
					<span className="label-text mb-2 font-medium">{label}</span>
					<input
						className="input input-bordered w-full"
						type={type}
						autoComplete={
							type === "password"
								? mode === "login"
									? "current-password"
									: "new-password"
								: name === "email"
									? "email"
									: "name"
						}
						value={f.state.value}
						onBlur={f.handleBlur}
						onChange={(e) => f.handleChange(e.target.value)}
						aria-invalid={f.state.meta.errors.length > 0}
					/>
					{f.state.meta.errors[0] && (
						<span className="label-text-alt mt-1 text-error">
							{String(f.state.meta.errors[0])}
						</span>
					)}
				</label>
			)}
		</form.Field>
	);
	return (
		<main className="grid min-h-screen bg-base-200 lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.9fr)]">
			<section className="hidden flex-col justify-between bg-primary p-12 text-primary-content lg:flex">
				<div className="flex items-center gap-3">
					<span className="grid size-12 place-items-center rounded-xl border border-primary-content/30 text-xl font-semibold">
						oo
					</span>
					<b className="text-xl">office office</b>
				</div>
				<div className="max-w-xl">
					<p className="mb-4 text-sm uppercase tracking-[.2em] opacity-70">
						A calmer way to work together
					</p>
					<h1 className="text-5xl font-semibold leading-tight">
						Keep the work visible. Keep the day human.
					</h1>
					<p className="mt-6 text-lg opacity-75">
						One shared place for your people, customers, projects, and plans.
					</p>
				</div>
				<p className="text-sm opacity-60">A shared office workspace</p>
			</section>
			<section className="grid place-items-center p-5 sm:p-10">
				<div className="w-full max-w-md">
					<div className="mb-8 flex items-center gap-3 lg:hidden">
						<span className="grid size-11 place-items-center rounded-xl bg-primary text-xl text-primary-content">
							oo
						</span>
						<b className="text-lg">office office</b>
					</div>
					<div className="card border border-base-300 bg-base-100 shadow-sm">
						<div className="card-body gap-5 p-6 sm:p-9">
							<div>
								<div className="badge badge-primary badge-outline mb-4">
									{mode === "setup" ? "First time setup" : "Welcome back"}
								</div>
								<h2 className="text-3xl font-semibold">
									{mode === "setup" ? "Create your office" : "Sign in"}
								</h2>
								<p className="mt-2 text-base-content/65">
									{mode === "setup"
										? "Set up your administrator account and workspace."
										: "Use your office account to continue."}
								</p>
							</div>
							{!persistentStorage && (
								<div className="alert border border-warning/20 bg-warning/10 text-sm">
									<ActionIcon name="info" />
									<span>
										This in-memory workspace resets when the server restarts.
									</span>
								</div>
							)}
							{persistentStorage && (
								<div className="alert border border-info/20 bg-info/10 text-sm">
									<ActionIcon name="info" />
									<span>
										Workspace records are saved in SQLite. External connectors
										and social posting are not available yet.
									</span>
								</div>
							)}
							{(error || formError) && (
								<div role="alert" className="alert alert-error text-sm">
									{error || formError}
								</div>
							)}
							<form
								onSubmit={(e) => {
									e.preventDefault();
									e.stopPropagation();
									void form.handleSubmit();
								}}
								className="grid gap-4"
							>
								{mode === "setup" && (
									<>
										{field("name", "Your name")}
										{field("workspaceName", "Workspace name")}
										<div className="flex items-start gap-3 rounded-box border border-base-300 p-3">
											<input
												id="bootstrap-sample-data"
												type="checkbox"
												className="checkbox checkbox-primary"
												checked={loadDemoData}
												disabled={busy}
												aria-describedby="bootstrap-sample-data-help"
												onChange={(event) =>
													setLoadDemoData(event.target.checked)
												}
											/>
											<div>
												<label
													htmlFor="bootstrap-sample-data"
													className="block cursor-pointer font-semibold"
												>
													Start with sample office data
												</label>
												<p
													id="bootstrap-sample-data-help"
													className="text-sm text-base-content/65"
												>
													Creates sample teammates, customers, projects, boards,
													tasks and a research report. No invitations or posts
													are sent.
												</p>
											</div>
										</div>
									</>
								)}
								{field("email", "Email address", "email")}
								{field("password", "Password", "password")}
								{mode === "setup" &&
									field("confirm", "Confirm password", "password")}
								<button className="btn btn-primary mt-2" disabled={busy}>
									{busy && (
										<span className="loading loading-spinner loading-sm" />
									)}
									{mode === "setup" ? "Create workspace" : "Sign in"}
								</button>
							</form>
							<p className="text-center text-sm text-base-content/55">
								Your account is managed by this workspace.
							</p>
						</div>
					</div>
				</div>
			</section>
		</main>
	);
}

function PageTitle({
	eyebrow,
	heading,
	description,
	action,
}: {
	eyebrow: string;
	heading: string;
	description: string;
	action?: ReactNode;
}) {
	return (
		<div className="mb-5 flex flex-wrap items-end justify-between gap-3">
			<div>
				<p className="text-sm font-semibold uppercase tracking-wider text-base-content/50">
					{eyebrow}
				</p>
				<h2 className="mt-1 text-xl font-semibold">{heading}</h2>
				<p className="mt-1 text-base text-base-content/65">{description}</p>
			</div>
			{action}
		</div>
	);
}
function RolesPage() {
	const roles = useQuery({
		queryKey: ["roles"],
		queryFn: () => listRoles(),
		retry: false,
	});
	return (
		<>
			<p className="workspace-intro">
				Roles are fixed presets. Humans and AI users share the same permissions,
				and AI keys inherit their user’s role.
			</p>
			{roles.isPending && (
				<div className="py-4">
					<Loading label="Loading roles" />
				</div>
			)}
			{roles.isError && (
				<div role="alert" className="alert alert-error">
					Could not load roles: {roles.error.message}
				</div>
			)}
			{roles.data && (
				<div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
					<table className="table">
						<caption className="sr-only">
							Permissions assigned to each fixed role
						</caption>
						<thead>
							<tr>
								<th>Role</th>
								<th>Description</th>
								<th>Permissions</th>
							</tr>
						</thead>
						<tbody>
							{roles.data.roles.map((role) => (
								<tr key={role.id}>
									<th scope="row" className="capitalize">
										{role.name}
									</th>
									<td>{role.description}</td>
									<td>
										<div className="flex max-w-xl flex-wrap gap-1">
											{role.permissions.map((permission) => (
												<span
													className="badge badge-outline badge-sm"
													key={permission}
												>
													{permission}
												</span>
											))}
										</div>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</>
	);
}

function Social({
	items,
	connections,
	demoMode,
	persistentStorage,
	canEdit,
	onEdit,
	onAdd,
}: {
	items: ScheduledPost[];
	connections: Workspace["connections"];
	demoMode: boolean;
	persistentStorage: boolean;
	canEdit: boolean;
	onEdit: (item: ScheduledPost) => void;
	onAdd: () => void;
}) {
	const [filter, setFilter] = useState("all");
	const tabsId = useId();
	const shown = items.filter(
		(post) => filter === "all" || post.status === filter,
	);
	return (
		<>
			<div
				className={`alert mb-5 border text-sm ${persistentStorage ? "border-info/20 bg-info/10" : "border-warning/20 bg-warning/10"}`}
			>
				<ActionIcon name="info" />
				<span>
					{demoMode
						? "Channels and scheduled times are sample records. Posts are never published from this workspace."
						: "The queue contains office records. Social posting is not available yet."}{" "}
					{persistentStorage
						? "Changes are saved in SQLite."
						: "Changes reset when the server restarts."}
				</span>
			</div>
			<p className="workspace-intro">
				Plan content and keep review status clear. Nothing here is published.
			</p>
			<section className="card mb-5 border border-base-300 bg-base-100 shadow-sm">
				<div className="card-body">
					<h2 className="font-semibold">
						{demoMode ? "Demo channels" : "Social channels"}
					</h2>
					<p className="text-sm text-base-content/60">
						{demoMode
							? "These entries illustrate the queue. Connecting accounts is not available."
							: connections.length > 0
								? "Social account connections and posting are not available yet."
								: "No social channels are connected yet. Account connections are not available."}
					</p>
					<div className="mt-2 flex flex-wrap gap-2">
						{connections.map((connection) => (
							<span
								key={connection.id}
								className="badge badge-lg badge-outline gap-2"
							>
								{connection.platform}
								<span
									className={`badge badge-sm ${connection.demo ? "badge-info" : "badge-ghost"}`}
								>
									{connection.demo ? "Demo channel" : connection.status}
								</span>
							</span>
						))}
					</div>
				</div>
			</section>
			<Tabs
				id={tabsId}
				label="Social queue filters"
				value={filter}
				onValueChange={setFilter}
				items={["all", "draft", "queued", "needs_review"].map((value) => ({
					value,
					label: value.replace("_", " "),
				}))}
				className="mb-5 capitalize"
			/>
			<TabPanel id={tabsId} value={filter}>
				{shown.length ? (
					<div className="grid gap-4 lg:grid-cols-2">
						{shown.map((post) => {
							const channel = connections.find(
								(c) => c.id === post.connectionId,
							);
							return (
								<article
									key={post.id}
									className="card border border-base-300 bg-base-100 shadow-sm"
								>
									<div className="card-body">
										<div className="flex items-center justify-between gap-2">
											<span className="badge badge-outline">
												{channel?.platform || "Unassigned channel"}
											</span>
											<span
												className={`badge ${post.status === "queued" ? "badge-success" : post.status === "needs_review" ? "badge-warning" : "badge-ghost"}`}
											>
												{post.status.replace("_", " ")}
											</span>
										</div>
										<p className="whitespace-pre-wrap text-sm leading-relaxed">
											{post.content}
										</p>
										<div className="flex items-center justify-between border-t border-base-200 pt-3 text-sm text-base-content/60">
											<span>
												{post.status === "draft"
													? "No schedule"
													: dateText(post.scheduledAt)}
											</span>
											{canEdit && (
												<button
													className="btn btn-ghost btn-sm"
													onClick={() => onEdit(post)}
												>
													<ActionIcon name="edit" />
													Edit
												</button>
											)}
										</div>
									</div>
								</article>
							);
						})}
					</div>
				) : (
					<Empty
						title="Nothing in the queue"
						body={
							connections.length === 0
								? "Connect a social channel before composing a post."
								: demoMode
									? "Draft a post to plan content for your team. The demo does not publish posts."
									: "Draft a post to plan content for your team. Social posting is not available yet."
						}
						action={
							canEdit && connections.length > 0 ? "Compose post" : undefined
						}
						onClick={onAdd}
					/>
				)}
			</TabPanel>
		</>
	);
}

function Settings({
	data,
	members,
	demoMode,
	persistentStorage,
	canManage,
	theme,
	onTheme,
	onSave,
	onSaveProfile,
	onSecret,
}: {
	data: Workspace;
	members: Member[];
	demoMode: boolean;
	persistentStorage: boolean;
	canManage: boolean;
	theme: string;
	onTheme: (theme: string) => void;
	onSave: (settings: Workspace["settings"]) => void;
	onSaveProfile: (
		bio: string,
		avatarUrl: string,
		avatarFileId: string,
	) => Promise<Member>;
	onSecret: (secret: string, token: string | null) => void;
}) {
	const [workspaceName, setWorkspaceName] = useState(
		data.settings.workspaceName,
	);
	const [timezone, setTimezone] = useState(data.settings.timezone);
	const [keyError, setKeyError] = useState("");
	const fieldId = useId();
	const queryClient = useQueryClient();
	const keysQuery = useQuery({
		queryKey: ["agent-keys"],
		queryFn: () => listAgentKeys(),
		enabled: canManage,
		retry: false,
	});
	useSourceAnchor(keysQuery.data);
	const rotateKeyMutation = useMutation({
		mutationFn: async (memberId: string) => {
			const token = sessionStorage.getItem(tokenKey);
			return { result: await rotateAgentKey(memberId), token };
		},
		onSuccess: ({ result, token }, memberId) => {
			if (!token || token !== sessionStorage.getItem(tokenKey)) return;
			onSecret(result.secret, token);
			if (memberId !== data.currentUser.id) {
				void queryClient.invalidateQueries({ queryKey: ["agent-keys"] });
			}
		},
		onError: (error) => setKeyError(error.message),
	});
	const revokeKeyMutation = useMutation({
		mutationFn: (id: string) => revokeAgentKey(id),
		onSuccess: () =>
			void queryClient.invalidateQueries({ queryKey: ["agent-keys"] }),
		onError: (error) => setKeyError(error.message),
	});
	const zones = useMemo(
		() => [
			...new Set([
				"UTC",
				Intl.DateTimeFormat().resolvedOptions().timeZone,
				"Asia/Kolkata",
				"America/New_York",
				"Europe/London",
			]),
		],
		[],
	);
	return (
		<div className="grid gap-5">
			<div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,.7fr)]">
				<section className="card border border-base-300 bg-base-100 shadow-sm">
					<div className="card-body">
						<p className="workspace-intro">
							Choose how your shared office looks and reads.
						</p>
						<Link
							to="/roles"
							className="link mb-4 inline-flex items-center gap-2"
						>
							<ActionIcon name="shield" />
							Roles &amp; permissions
						</Link>
						<form
							className="grid gap-5"
							onSubmit={(e) => {
								e.preventDefault();
								onSave({
									...data.settings,
									workspaceName,
									timezone,
									defaultTheme: theme,
								});
							}}
						>
							<label className="form-control">
								<span className="label-text mb-2 font-medium">
									Workspace name
								</span>
								<input
									className="input input-bordered"
									value={workspaceName}
									onChange={(e) => setWorkspaceName(e.target.value)}
									disabled={!canManage}
								/>
							</label>
							<div className="form-control">
								<label
									className="label-text mb-2 font-medium"
									htmlFor={`${fieldId}-timezone`}
								>
									Timezone
								</label>
								<select
									id={`${fieldId}-timezone`}
									className="select select-bordered"
									value={timezone}
									onChange={(e) => setTimezone(e.target.value)}
									disabled={!canManage}
								>
									{zones.map((zone) => (
										<option key={zone}>{zone}</option>
									))}
								</select>
							</div>
							<div className="form-control">
								<label
									className="label-text mb-2 font-medium"
									htmlFor={`${fieldId}-theme`}
								>
									Color theme
								</label>
								<select
									id={`${fieldId}-theme`}
									className="select select-bordered"
									aria-describedby={`${fieldId}-theme-help`}
									value={theme}
									onChange={(e) => onTheme(e.target.value)}
								>
									{themes.map((item) => (
										<option key={item} value={item}>
											{item.replace(/([a-z])([A-Z])/g, "$1 $2")}
										</option>
									))}
								</select>
								<span
									id={`${fieldId}-theme-help`}
									className="label-text-alt mt-1"
								>
									Your theme applies in this browser. The workspace default is
									saved by an administrator.
								</span>
							</div>
							{canManage && (
								<div className="card-actions justify-end">
									<button className="btn btn-primary">
										Save workspace settings
									</button>
								</div>
							)}
						</form>
						{!canManage && (
							<p className="text-sm text-base-content/60">
								Only an administrator can change workspace name and timezone.
							</p>
						)}
					</div>
				</section>
				<section className="card border border-base-300 bg-base-100 shadow-sm">
					<div className="card-body">
						<p className="text-sm font-semibold uppercase tracking-wider text-base-content/50">
							Your profile
						</p>
						<SelfProfileEditor
							key={data.currentUser.id}
							member={data.currentUser}
							onSave={onSaveProfile}
						/>
						<div className="divider" />
						<span className="badge badge-primary badge-outline w-fit capitalize">
							{data.currentUser.role}
						</span>
						<p className="text-sm text-base-content/65">
							Your access:{" "}
							{data.currentUser.role === "admin"
								? "All modules"
								: data.permissions.join(", ") || "No business modules"}
						</p>
						<div
							className={`alert mt-2 border text-sm ${persistentStorage ? "border-info/20 bg-info/10" : "border-warning/20 bg-warning/10"}`}
						>
							<ActionIcon name="info" />
							<span>
								{demoMode
									? "This workspace includes sample records."
									: "This workspace contains office records."}{" "}
								{persistentStorage
									? "Changes are saved in SQLite and persist across server restarts."
									: "Changes reset when the server restarts."}
							</span>
						</div>
					</div>
				</section>
			</div>
			{canManage && (
				<section className="card border border-base-300 bg-base-100 shadow-sm">
					<div className="card-body">
						<PageTitle
							eyebrow="Agent access"
							heading="AI access keys"
							description="AI users receive a key when created. Rotate a key here if it needs replacing."
						/>
						<div
							className={`alert border text-sm ${persistentStorage ? "border-info/20 bg-info/10" : "border-warning/20 bg-warning/10"}`}
						>
							<ActionIcon name="info" />
							<span>
								{!persistentStorage ? (
									<>
										Use each key as the bearer credential for your MCP client.
										Access follows the AI user’s role. Metadata resets when the
										server restarts.
									</>
								) : (
									<>
										Use each key as the bearer credential for your MCP client.
										Access follows the AI user’s role. Metadata is saved in
										SQLite.
									</>
								)}
							</span>
						</div>
						{keyError && (
							<div role="alert" className="alert alert-error">
								{keyError}
								<button
									className="btn btn-ghost btn-xs"
									onClick={() => setKeyError("")}
								>
									Dismiss
								</button>
							</div>
						)}
						<div className="grid gap-2">
							{members
								.filter((member) => member.kind === "agent")
								.map((member) => (
									<div className="key-row" key={member.id}>
										<div>
											<b>{member.name}</b>
											<p>
												Role: <span className="capitalize">{member.role}</span>
											</p>
											<small>{member.status}</small>
										</div>
										{member.status === "active" && (
											<button
												className="btn btn-outline btn-sm"
												disabled={rotateKeyMutation.isPending}
												onClick={() => {
													setKeyError("");
													rotateKeyMutation.mutate(member.id);
												}}
											>
												Rotate key
											</button>
										)}
									</div>
								))}
							{!members.some((member) => member.kind === "agent") && (
								<p className="text-sm text-base-content/60">
									Create an AI user in Team to issue its first key.
								</p>
							)}
						</div>
						{keysQuery.isPending && (
							<div className="py-4">
								<Loading label="Loading keys" />
							</div>
						)}
						{keysQuery.isError && (
							<div role="alert" className="alert alert-error">
								Could not load agent keys: {keysQuery.error.message}
							</div>
						)}
						{keysQuery.data && (
							<div className="key-list">
								<h3>Existing keys</h3>
								{keysQuery.data.keys.length === 0 ? (
									<p className="text-sm text-base-content/60">
										{members.some(
											(member) =>
												member.kind === "agent" && member.status === "active",
										)
											? "No agent keys have been created."
											: "Create an active AI user in Team before issuing a key."}
									</p>
								) : (
									keysQuery.data.keys.map((key) => (
										<article
											className="key-row"
											key={key.id}
											id={`source-agent_key-${key.id}`}
										>
											<div>
												<b>{key.name}</b>
												<p>
													AI user:{" "}
													{members.find((member) => member.id === key.memberId)
														?.name || "Unknown AI user"}
												</p>
												<small>
													{key.revoked
														? "Revoked"
														: Number(key.expiresAt) * 1000 <= Date.now()
															? "Expired"
															: `Active · expires ${new Date(Number(key.expiresAt) * 1000).toLocaleDateString()}`}
												</small>
											</div>
											{!key.revoked &&
												Number(key.expiresAt) * 1000 > Date.now() && (
													<button
														className="btn btn-outline btn-error btn-sm"
														disabled={revokeKeyMutation.isPending}
														onClick={() => revokeKeyMutation.mutate(key.id)}
													>
														Revoke
													</button>
												)}
										</article>
									))
								)}
							</div>
						)}
					</div>
				</section>
			)}
		</div>
	);
}
