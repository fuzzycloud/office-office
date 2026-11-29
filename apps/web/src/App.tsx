import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useMatches, useNavigate } from "@tanstack/react-router";
import {
	type FormEvent,
	type ReactNode,
	useEffect,
	useId,
	useMemo,
	useState,
} from "react";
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
import Files, { ProfileUpload } from "./Files";
import MemberAvatar from "./MemberAvatar";
import NotificationBell from "./NotificationBell";
import Notifications from "./Notifications";
import ProjectWorkspace from "./projects/ProjectWorkspace";
import Reports from "./Reports";
import { useSourceAnchor } from "./SourceLink";
import { Button, Field } from "./ui/controls";
import { Dialog } from "./ui/Dialog";
import { Empty, Loading, Notice, Toast } from "./ui/feedback";
import { TabPanel, Tabs } from "./ui/Tabs";
import type { CommandItem } from "./workspace/CommandMenu";
import {
	type SectionId as Page,
	pagePaths,
	pathPages,
	sections,
} from "./workspace/navigation";
import { WorkspaceShell } from "./workspace/WorkspaceShell";

type RecordDraft = {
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
type SaveInput =
	| { kind: "member"; value: Member }
	| { kind: "customer"; value: Customer }
	| { kind: "post"; value: ScheduledPost }
	| { kind: "settings"; value: Workspace["settings"] };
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
const initials = (name: string) =>
	name
		.split(/\s+/)
		.map((part) => part[0])
		.join("")
		.slice(0, 2)
		.toUpperCase();
const validAvatarUrl = (value: string) => {
	if (!value) return true;
	if (
		new TextEncoder().encode(value).length > 2048 ||
		/[\s\\\u0000-\u001f\u007f]/.test(value)
	)
		return false;
	try {
		const url = new URL(value);
		return (
			url.protocol === "https:" &&
			!!url.hostname &&
			!url.username &&
			!url.password
		);
	} catch {
		return false;
	}
};

export default function App() {
	const matchedPath = useMatches({
		select: (matches) => matches.at(-1)?.fullPath,
	});
	const page = pathPages[matchedPath ?? ""] ?? "overview";
	const routerNavigate = useNavigate();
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
	const [dialog, setDialog] = useState<null | "member" | "customer" | "post">(
		null,
	);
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
	function edit(kind: NonNullable<typeof dialog> | "project", item?: object) {
		if (kind === "project") {
			void routerNavigate({
				to: "/projects",
				search: (previous) =>
					page === "projects"
						? { ...previous, create: "project" as const }
						: { create: "project" as const, view: "list" as const },
				resetScroll: false,
			});
			return;
		}
		setEditing(item ? { ...item } : null);
		setDialog(kind);
	}
	function refresh() {
		void queryClient.invalidateQueries({ queryKey: ["workspace"] });
		setDialog(null);
		setEditing(null);
	}
	const mutation = useMutation({
		mutationFn: async (payload: SaveInput) => {
			const token = sessionStorage.getItem(tokenKey);
			const result = await (payload.kind === "member"
				? saveMember(payload.value)
				: payload.kind === "customer"
					? saveCustomer(payload.value)
					: payload.kind === "post"
						? savePost(payload.value)
						: saveSettings(payload.value));
			return { result, token };
		},
		onSuccess: ({ result, token }) => {
			if (
				!token ||
				token !== sessionToken ||
				token !== sessionStorage.getItem(tokenKey)
			)
				return;
			if (result && "secret" in result && result.secret) {
				setSecretToReveal(result.secret);
			}
			refresh();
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
	const counts = {
		projects: data.projects.filter((x) => x.status === "active").length,
		customers: data.customers.length,
		queued: data.posts.filter(
			(x) => x.status === "queued" || x.status === "needs_review",
		).length,
	};
	const saveRecord = (kind: NonNullable<typeof dialog>, draft: RecordDraft) => {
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
		id: NonNullable<typeof dialog> | "project";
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

				{page === "overview" && (
					<Overview
						data={data}
						counts={counts}
						navigate={navigate}
						canView={canView}
					/>
				)}
				{page === "team" && (
					<Team
						members={data.members}
						canEdit={canManageTeam}
						onEdit={(person) => edit("member", person)}
					/>
				)}
				{page === "roles" && <RolesPage />}
				{page === "notifications" && <Notifications workspace={data} />}
				{page === "files" && <Files workspace={data} />}
				{page === "customers" && (
					<Customers
						items={data.customers}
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
						onSaveProfile={async (bio, avatarUrl, avatarFileId) => {
							await saveProfile(bio, avatarUrl, avatarFileId);
							await queryClient.invalidateQueries({
								queryKey: ["workspace"],
							});
						}}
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

			{dialog && (
				<RecordDialog
					kind={dialog}
					initial={editing}
					data={data}
					busy={mutation.isPending}
					error={mutation.isError ? mutation.error.message : undefined}
					onClose={() => {
						setDialog(null);
						setEditing(null);
					}}
					onSubmit={(value) => saveRecord(dialog, value)}
				/>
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
function Overview({
	data,
	counts,
	navigate,
	canView,
}: {
	data: Workspace;
	counts: { projects: number; customers: number; queued: number };
	navigate: (page: Page) => void;
	canView: (page: Page) => boolean;
}) {
	const activity = data.activity.slice(0, 5);
	const allCards: Array<[string, number, Page, string]> = [
		["Active projects", counts.projects, "projects", "primary"],
		["Customers", counts.customers, "customers", "secondary"],
		["In social queue", counts.queued, "social", "accent"],
	];
	const cards = allCards.filter((item) => canView(item[2]));
	return (
		<div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)]">
			<div className="space-y-6">
				<section>
					<PageTitle
						eyebrow="A quick pulse"
						heading="What’s moving"
						description="A current view of the work the team has in front of it."
					/>
					<div className="grid gap-3 sm:grid-cols-3">
						{cards.map(([label, value, page, color]) => (
							<button
								key={label}
								onClick={() => navigate(page)}
								className={`card border border-base-300 bg-base-100 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow ${color}`}
							>
								<div className="card-body gap-2 p-5">
									<span className="text-sm text-base-content/65">{label}</span>
									<b className="text-3xl">{value}</b>
									<span className="text-sm text-base-content/55">
										View {label.toLowerCase()} →
									</span>
								</div>
							</button>
						))}
					</div>
				</section>
				{canView("projects") && (
					<section className="card border border-base-300 bg-base-100 shadow-sm">
						<div className="card-body">
							<PageTitle
								eyebrow="Project desk"
								heading="Projects in motion"
								description="The active work your team is carrying."
								action={
									<button
										className="btn btn-ghost btn-sm"
										onClick={() => navigate("projects")}
									>
										All projects →
									</button>
								}
							/>
							{data.projects
								.filter((x) => x.status === "active")
								.slice(0, 4)
								.map((p) => (
									<div
										key={p.id}
										className="flex items-center gap-3 border-t border-base-200 py-3"
									>
										<div className="grid size-10 place-items-center rounded-xl bg-primary/10 font-semibold text-primary">
											{initials(p.name)}
										</div>
										<div className="min-w-0 flex-1">
											<b className="block truncate">{p.name}</b>
											<span className="text-sm text-base-content/60">
												{data.customers.find((c) => c.id === p.customerId)
													?.company || "Internal project"}
											</span>
										</div>
										<span className="badge badge-success badge-outline">
											Active
										</span>
									</div>
								))}
							{!data.projects.some((x) => x.status === "active") && (
								<Empty
									title="No active projects yet"
									body="When a project starts, it will show up here."
									action="View projects"
									onClick={() => navigate("projects")}
								/>
							)}
						</div>
					</section>
				)}
			</div>
			<div className="space-y-6">
				<section className="card border border-base-300 bg-base-100 shadow-sm">
					<div className="card-body">
						<PageTitle
							eyebrow="Recent activity"
							heading="Around the office"
							description="The latest recorded workspace updates."
						/>
						{activity.length ? (
							<ul className="timeline timeline-vertical timeline-compact">
								{activity.map((item) => (
									<li key={item.id}>
										<div className="timeline-middle">
											<span className="grid size-7 place-items-center rounded-full bg-base-200 text-sm">
												•
											</span>
										</div>
										<div className="timeline-end mb-4 ml-3 w-full">
											<div className="text-sm">{item.summary}</div>
											<div className="mt-1 text-sm text-base-content/55">
												{item.actorName} · {dateText(item.occurredAt)}
											</div>
										</div>
										<hr />
									</li>
								))}
							</ul>
						) : (
							<Empty
								title="A little quiet here"
								body="Updates will appear as your team records work."
							/>
						)}
					</div>
				</section>
				<section className="card border border-base-300 bg-base-100 shadow-sm">
					<div className="card-body">
						<p className="text-sm font-semibold uppercase tracking-wider text-base-content/50">
							Quick links
						</p>
						<div className="menu mt-2 rounded-box bg-base-200 p-2">
							{canView("customers") && (
								<li>
									<button onClick={() => navigate("customers")}>
										Add a customer <span className="ml-auto">→</span>
									</button>
								</li>
							)}
							{canView("projects") && (
								<li>
									<button onClick={() => navigate("projects")}>
										Start a project <span className="ml-auto">→</span>
									</button>
								</li>
							)}
							{canView("social") && (
								<li>
									<button onClick={() => navigate("social")}>
										Review social queue <span className="ml-auto">→</span>
									</button>
								</li>
							)}
						</div>
					</div>
				</section>
			</div>
		</div>
	);
}
function Team({
	members,
	canEdit,
	onEdit,
}: {
	members: Member[];
	canEdit: boolean;
	onEdit: (item: Member) => void;
}) {
	useSourceAnchor(members);
	return (
		<>
			<p className="workspace-intro">People and AI users in this workspace.</p>
			{!canEdit && (
				<div className="alert mb-4">
					You can view team details. An administrator manages team access.
				</div>
			)}
			<div className="overflow-x-auto rounded-box border border-base-300 bg-base-100">
				<table className="table">
					<thead>
						<tr>
							<th>Person</th>
							<th>Role</th>
							<th>Department</th>
							<th>Status</th>
							{canEdit && (
								<th>
									<span className="sr-only">Actions</span>
								</th>
							)}
						</tr>
					</thead>
					<tbody>
						{members.map((person) => (
							<tr key={person.id} id={`source-member-${person.id}`}>
								<td>
									<div className="flex items-center gap-3">
										<MemberAvatar
											name={person.name}
											avatarUrl={person.avatarUrl}
											avatarFileId={person.avatarFileId}
										/>
										<span>
											<b className="block">{person.name}</b>
											{person.kind === "agent" && (
												<span className="badge badge-secondary badge-sm">
													AI user
												</span>
											)}
											{person.bio && (
												<span className="mt-1 block max-w-md whitespace-pre-wrap text-sm text-base-content/70">
													{person.bio}
												</span>
											)}
											<span className="text-sm text-base-content/60">
												{person.email}
											</span>
										</span>
									</div>
								</td>
								<td className="capitalize">{person.role}</td>
								<td>{person.department || "—"}</td>
								<td>
									<span
										className={`badge ${person.status === "active" ? "badge-success" : "badge-ghost"}`}
									>
										{person.status === "pending"
											? "Pending setup"
											: person.status}
									</span>
								</td>
								{canEdit && (
									<td>
										<button
											className="btn btn-ghost btn-sm"
											onClick={() => onEdit(person)}
										>
											<ActionIcon name="edit" />
											Edit
										</button>
									</td>
								)}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</>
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

function Customers({
	items,
	canEdit,
	onEdit,
	onAdd,
}: {
	items: Customer[];
	canEdit: boolean;
	onEdit: (item: Customer) => void;
	onAdd: () => void;
}) {
	const [search, setSearch] = useState("");
	useSourceAnchor(items);
	const filtered = items.filter((item) =>
		`${item.name} ${item.company} ${item.email}`
			.toLowerCase()
			.includes(search.toLowerCase()),
	);
	return (
		<>
			<p className="workspace-intro">
				Keep the key people and context close to your team’s work.
			</p>
			<div className="mb-4 flex flex-wrap items-center justify-between gap-3">
				<label className="input input-bordered flex w-full max-w-md items-center gap-2 bg-base-100">
					<ActionIcon name="search" />
					<input
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search customers"
						aria-label="Search customers"
					/>
				</label>
				<span className="text-sm text-base-content/60">
					{filtered.length} {filtered.length === 1 ? "customer" : "customers"}
				</span>
			</div>
			{filtered.length ? (
				<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
					{filtered.map((item) => (
						<article
							className="card border border-base-300 bg-base-100 shadow-sm"
							id={`source-customer-${item.id}`}
							key={item.id}
						>
							<div className="card-body">
								<div className="flex items-start justify-between gap-3">
									<div className="flex items-center gap-3">
										<div className="grid size-11 place-items-center rounded-xl bg-secondary/15 font-semibold text-secondary">
											{initials(item.company || item.name)}
										</div>
										<div>
											<h3 className="font-semibold">
												{item.company || item.name}
											</h3>
											<p className="text-sm text-base-content/60">
												{item.name}
											</p>
										</div>
									</div>
									<span
										className={`badge ${item.status === "active" ? "badge-success badge-outline" : "badge-ghost"}`}
									>
										{item.status}
									</span>
								</div>
								<div className="divider my-0" />
								<p className="text-sm text-base-content/70">
									{item.email || "No email recorded"}
								</p>
								<p className="line-clamp-3 min-h-12 text-sm text-base-content/60">
									{item.notes || "No notes yet."}
								</p>
								{canEdit && (
									<div className="card-actions justify-end">
										<button
											className="btn btn-ghost btn-sm"
											onClick={() => onEdit(item)}
										>
											<ActionIcon name="edit" />
											Edit details
										</button>
									</div>
								)}
							</div>
						</article>
					))}
				</div>
			) : (
				<Empty
					title={items.length ? "No matches" : "No customers yet"}
					body={
						items.length
							? "Try a different search."
							: "Add a customer to keep useful context close to the work."
					}
					action={canEdit && !items.length ? "Add a customer" : undefined}
					onClick={onAdd}
				/>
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
	) => Promise<void>;
	onSecret: (secret: string, token: string | null) => void;
}) {
	const [workspaceName, setWorkspaceName] = useState(
		data.settings.workspaceName,
	);
	const [timezone, setTimezone] = useState(data.settings.timezone);
	const [keyError, setKeyError] = useState("");
	const [bio, setBio] = useState(data.currentUser.bio);
	const [avatarUrl, setAvatarUrl] = useState(data.currentUser.avatarUrl);
	const [avatarFileId, setAvatarFileId] = useState(
		data.currentUser.avatarFileId,
	);
	const [profileError, setProfileError] = useState("");
	const [profileSaved, setProfileSaved] = useState(false);
	const [profileBusy, setProfileBusy] = useState(false);
	const fieldId = useId();
	const queryClient = useQueryClient();
	useEffect(() => {
		setBio(data.currentUser.bio);
		setAvatarUrl(data.currentUser.avatarUrl);
		setAvatarFileId(data.currentUser.avatarFileId);
	}, [
		data.currentUser.bio,
		data.currentUser.avatarUrl,
		data.currentUser.avatarFileId,
	]);
	const keysQuery = useQuery({
		queryKey: ["agent-keys"],
		queryFn: () => listAgentKeys(),
		enabled: canManage,
		retry: false,
	});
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
						<div className="flex items-center gap-3">
							<MemberAvatar
								name={data.currentUser.name}
								avatarUrl={data.currentUser.avatarUrl}
								avatarFileId={data.currentUser.avatarFileId}
								className="size-14"
							/>
							<h2 className="text-xl font-semibold">{data.currentUser.name}</h2>
						</div>
						<div className="grid gap-1 text-sm text-base-content/65">
							<span>{data.currentUser.email}</span>
							<span>
								{data.currentUser.jobTitle} · {data.currentUser.department}
							</span>
						</div>
						<ProfileUpload
							memberId={data.currentUser.id}
							currentFileId={avatarFileId}
							onUploaded={async (id) => {
								await onSaveProfile(bio, "", id);
								setAvatarFileId(id);
								setAvatarUrl("");
							}}
							onRemove={
								avatarFileId
									? async () => {
											await onSaveProfile(bio, "", "");
											setAvatarFileId("");
											setAvatarUrl("");
										}
									: undefined
							}
						/>
						<form
							className="mt-4 grid gap-3"
							onSubmit={async (event) => {
								event.preventDefault();
								setProfileError("");
								setProfileSaved(false);
								setProfileBusy(true);
								try {
									if (new TextEncoder().encode(bio).length > 2000)
										throw new Error("Bio must be 2000 bytes or fewer.");
									if (!validAvatarUrl(avatarUrl.trim()))
										throw new Error(
											"Enter an HTTPS image URL without credentials (2048 bytes maximum).",
										);
									await onSaveProfile(bio, avatarUrl.trim(), avatarFileId);
									setProfileSaved(true);
								} catch (error) {
									setProfileError(
										error instanceof Error
											? error.message
											: "Could not save your profile.",
									);
								} finally {
									setProfileBusy(false);
								}
							}}
						>
							<div className="form-control">
								<label
									htmlFor={`${fieldId}-profile-picture`}
									className="label-text mb-2 font-medium"
								>
									Profile picture URL (hosted HTTPS image)
								</label>
								<input
									id={`${fieldId}-profile-picture`}
									aria-describedby={`${fieldId}-profile-picture-help`}
									className="input input-bordered"
									type="url"
									value={avatarUrl}
									onChange={(event) => {
										setAvatarUrl(event.target.value);
										setAvatarFileId("");
									}}
									placeholder="https://example.com/photo.jpg"
								/>
								<span
									id={`${fieldId}-profile-picture-help`}
									className="label-text-alt mt-1"
								>
									A hosted URL replaces your uploaded picture. Leave blank to
									use initials.
								</span>
							</div>
							<label className="form-control">
								<span className="label-text mb-2 font-medium">Bio</span>
								<textarea
									className="textarea textarea-bordered min-h-24"
									maxLength={2000}
									value={bio}
									onChange={(event) => setBio(event.target.value)}
								/>
							</label>
							{profileError && (
								<p role="alert" className="text-sm text-error">
									{profileError}
								</p>
							)}
							{profileSaved && (
								<Toast onDismiss={() => setProfileSaved(false)}>
									Profile saved.
								</Toast>
							)}
							<button className="btn btn-primary w-fit" disabled={profileBusy}>
								{profileBusy && (
									<span className="loading loading-spinner loading-sm" />
								)}
								Save profile
							</button>
						</form>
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
										<article className="key-row" key={key.id}>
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

function localDateTime(value: string) {
	if (!value) return "";
	const date = new Date(value);
	const pad = (part: number) => String(part).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function RecordDialog({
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
			labelledBy="record-title"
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
						<h2 className="mt-1 text-2xl font-semibold" id="record-title">
							{isEdit ? "Edit " : "Add "}
							{labels[kind]}
						</h2>
					</div>
					<button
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
