import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	Link,
	useBlocker,
	useMatches,
	useNavigate,
	useSearch,
} from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import ActionIcon from "./ActionIcon";
import {
	bootstrapAdmin,
	type Customer,
	getSetupStatus,
	getWorkspace,
	login,
	logout,
	type Member,
	recoverBrowserSession,
	type SettingsInput,
	saveCustomer,
	saveMember,
	saveProfile,
	saveSettings,
	sessionChangedEvent,
	sessionExpiredMessage,
} from "./api";
import {
	beginCredentialTransition,
	endCredentialTransition,
	requireCurrentSession,
	rotateOwnBrowserKey,
	sessionIdentity,
} from "./api/browser";
import AuthScreen from "./auth/AuthPage";
import { customerSearch } from "./customers/search";
import CustomerWorkspace from "./customers/Workspace";
import Files from "./Files";
import Home from "./home/Home";
import NotificationBell from "./NotificationBell";
import Notifications from "./Notifications";
import { attentionSearch } from "./notifications/search";
import SelfProfileEditor from "./profile/SelfProfileEditor";
import ProjectWorkspace from "./projects/ProjectWorkspace";
import { projectSearch } from "./projects/search";
import RecordEditor, {
	type RecordDraft as RecordEditorDraft,
} from "./records/RecordDialog";
import Reports from "./reports/Workspace";
import RolesScreen from "./settings/Roles";
import SettingsWorkspace from "./settings/Workspace";
import { socialSearch } from "./social/search";
import SocialWorkspace from "./social/Workspace";
import { matchesMemberQuery, teamSearch } from "./team/search";
import TeamWorkspace from "./team/Workspace";
import { Button } from "./ui/controls";
import { Dialog } from "./ui/Dialog";
import { Loading, Notice } from "./ui/feedback";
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
	| { kind: "customer"; value: Customer };
type RecordKind = "member" | "customer";
type CreateKind = RecordKind | "post" | "project" | "notification";
const tokenKey = "office-office-session";
const initialTheme = localStorage.getItem("office-office-theme") || "light";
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
	const [keyTransitionBusy, setKeyTransitionBusy] = useState(false);
	const keyTransition = useRef(false);
	const [keyTransitionError, setKeyTransitionError] = useState("");
	useBlocker({
		disabled: !keyTransitionBusy,
		withResolver: false,
		shouldBlockFn: () => keyTransition.current,
		enableBeforeUnload: () => keyTransition.current,
	});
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
	const [secretToReveal, setSecretToReveal] = useState<{
		secret: string;
		identity: string;
		principalId: string;
	}>();
	const principal = useRef<{ id?: string; role?: string }>({});
	const pendingSecrets = useRef(
		new Map<
			string,
			{ secret: string; identity: string; principalId?: string }
		>(),
	);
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
			setSecretToReveal(undefined);
			pendingSecrets.current.clear();
			void queryClient.cancelQueries();
			queryClient.clear();
			if ((event as CustomEvent<string>).detail === "expired") {
				setCheckingSession(false);
				setSessionNotice(sessionExpiredMessage);
			} else {
				setSessionNotice(
					"Your account session changed in another tab. Sign in again if needed.",
				);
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
		enabled: !!sessionToken && !checkingSession && !keyTransitionBusy,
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
			setSecretToReveal(undefined);
			setSignOutError("");
			setSessionNotice("");
			setRecoveryError("");
			setCheckingSession(false);
			queryClient.clear();
			setSessionToken(session.sessionId);
		},
	});
	const data = workspace.data;
	const workspaceReadError = workspace.error?.message;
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
	principal.current = { id: me?.id, role: me?.role };
	useEffect(() => {
		if (
			secretToReveal &&
			(secretToReveal.identity !== sessionIdentity() ||
				secretToReveal.principalId !== me?.id ||
				me?.role !== "admin")
		)
			setSecretToReveal(undefined);
	}, [secretToReveal, me?.id, me?.role]);
	function revealSecret(secret: string, identity: string) {
		if (
			identity !== sessionIdentity() ||
			principal.current.role !== "admin" ||
			!principal.current.id
		)
			return;
		setSecretToReveal({ secret, identity, principalId: principal.current.id });
	}
	async function rotateSelf() {
		if (
			keyTransition.current ||
			!me ||
			me.kind !== "agent" ||
			me.role !== "admin"
		)
			return;
		const memberId = me.id;
		const original = sessionIdentity();
		keyTransition.current = true;
		setKeyTransitionBusy(true);
		setKeyTransitionError("");
		setSecretToReveal(undefined);
		let identity = original;
		let barrier: string | undefined;
		let confirmed = false;
		try {
			// Let React disable protected observers before replacing the credential.
			await new Promise<void>((resolve) =>
				requestAnimationFrame(() => resolve()),
			);
			requireCurrentSession(original);
			identity = beginCredentialTransition(original);
			barrier = identity;
			const receipt = await rotateOwnBrowserKey(memberId, identity);
			identity = receipt.identity;
			confirmed = true;
			requireCurrentSession(identity);
			await queryClient.cancelQueries();
			requireCurrentSession(identity);
			setSessionToken(receipt.sessionId);
			const ownsAdminReceipt =
				receipt.user.role === "admin" &&
				principal.current.id === memberId &&
				principal.current.role === "admin";
			if (ownsAdminReceipt) {
				// A confirmed key receipt is independent of the following fallible read.
				setSecretToReveal({
					secret: receipt.secret,
					identity,
					principalId: memberId,
				});
				queryClient.removeQueries({
					// Setup is public and unchanged by this same-member transition.
					// Evicting its active query can hide the receipt behind setup loading.
					predicate: (query) =>
						query.queryKey[0] !== "workspace" && query.queryKey[0] !== "setup",
				});
			} else {
				queryClient.clear();
			}
			const fresh = await queryClient.fetchQuery({
				queryKey: ["workspace"],
				queryFn: () => getWorkspace(),
				retry: false,
				staleTime: 0,
			});
			requireCurrentSession(identity);
			if (
				fresh.currentUser.id !== memberId ||
				fresh.currentUser.role !== "admin"
			)
				setSecretToReveal(undefined);
		} catch (cause) {
			if (identity === sessionIdentity())
				setKeyTransitionError(
					confirmed
						? `Your key was rotated and the new session was established, but the workspace could not be refreshed. ${cause instanceof Error ? cause.message : "Refresh the workspace to continue."}`
						: `${cause instanceof Error ? cause.message : "The key rotation could not be confirmed."} A key may already have been replaced. Check your session before another explicit rotation.`,
				);
		} finally {
			if (barrier) endCredentialTransition(barrier);
			keyTransition.current = false;
			setKeyTransitionBusy(false);
		}
	}
	async function persistSettings(value: SettingsInput) {
		const identity = sessionIdentity();
		const receipt = await saveSettings(value);
		requireCurrentSession(identity);
		await queryClient.invalidateQueries({ queryKey: ["workspace"] });
		requireCurrentSession(identity);
		return receipt.settings;
	}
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
		setSecretToReveal(undefined);
		void queryClient.cancelQueries();
		queryClient.clear();
	}
	function edit(kind: CreateKind, item?: object) {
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
		if (kind === "post") {
			void routerNavigate({
				to: "/social",
				search: (previous) =>
					page === "social"
						? { ...socialSearch(previous), create: "post", edit: undefined }
						: { create: "post" },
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
			const identity = sessionIdentity();
			const result = await (payload.kind === "member"
				? saveMember(payload.value)
				: saveCustomer(payload.value));
			const receiptId = crypto.randomUUID();
			if ("secret" in result && result.secret) {
				pendingSecrets.current.set(receiptId, {
					secret: result.secret,
					identity,
					principalId: principal.current.id,
				});
				return {
					result: { ...result, secret: "" },
					token,
					origin,
					identity,
					receiptId,
				};
			}
			return { result, token, origin, identity, receiptId };
		},
		onSuccess: async (
			{ result, token, origin, identity, receiptId },
			submitted,
		) => {
			const secretReceipt = pendingSecrets.current.get(receiptId);
			pendingSecrets.current.delete(receiptId);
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
			if (
				secretReceipt?.principalId === principal.current.id &&
				secretReceipt?.identity === identity
			)
				revealSecret(secretReceipt.secret, identity);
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
			<AuthScreen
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
			<AuthScreen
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
	if (workspace.isError && !(["social", "settings"].includes(page) && data))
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
		) : undefined;
	const allowedSections = sections.filter((section) => canView(section.id));
	const commands: CommandItem[] = allowedSections.map((section) => ({
		id: `navigate-${section.id}`,
		label: `Go to ${section.label}`,
		onSelect: () => navigate(section.id),
	}));
	const createCommands: Array<{
		id: CreateKind;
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
				notifications={
					keyTransitionBusy ? undefined : <NotificationBell workspace={data} />
				}
				primaryAction={primaryAction}
				onSettings={() => navigate("settings")}
				onSignOut={signOut}
			>
				{signOutError && <Notice className="mb-4">{signOutError}</Notice>}
				{mutation.isError && (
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
				{page === "roles" && <RolesScreen />}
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
					<SocialWorkspace
						workspace={data}
						canEdit={canWrite("social")}
						readError={workspaceReadError}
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
					<SettingsWorkspace
						workspace={data}
						theme={theme}
						onTheme={updateTheme}
						onSave={persistSettings}
						onSaveProfile={saveSelfProfile}
						onRevealSecret={revealSecret}
						onRotateSelf={rotateSelf}
						credentialBusy={keyTransitionBusy}
						readError={workspaceReadError}
					/>
				)}
			</WorkspaceShell>

			{keyTransitionError && <Notice>{keyTransitionError}</Notice>}
			{keyTransitionBusy && (
				<Dialog labelledBy="key-transition-heading" busy onClose={() => {}}>
					<div className="modal-box">
						<h2 id="key-transition-heading">Rotating your access key</h2>
						<Loading label="Establishing your new session" />
					</div>
				</Dialog>
			)}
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
			{secretToReveal &&
				secretToReveal.identity === sessionIdentity() &&
				secretToReveal.principalId === me.id &&
				me.role === "admin" && (
					<SecretReveal
						secret={secretToReveal.secret}
						onClose={() => setSecretToReveal(undefined)}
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
