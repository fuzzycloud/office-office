import { Code, ConnectError, type Interceptor } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { createOfficeClient } from "./client";

export const key = "office-office-session";
const generationKey = "office-office-session-generation";
export const sessionChangedEvent = "office-office-session-changed";
export const sessionExpiredMessage =
	"Your session expired. Sign in again to continue.";
export const isCookieSession = (token?: string | null) =>
	!!token?.startsWith("cookie:");
const generation = () => localStorage.getItem(generationKey);
export const sessionIdentity = () =>
	`${sessionStorage.getItem(key) || ""}:${generation() || ""}`;
export function requireCurrentSession(identity: string) {
	if (identity !== sessionIdentity())
		throw new ConnectError(
			"The session changed during this request.",
			Code.Canceled,
		);
}
function announceSession(reason: string) {
	window.dispatchEvent(
		new CustomEvent(sessionChangedEvent, { detail: reason }),
	);
}
export function invalidateSession(token: string | undefined) {
	if (!token || sessionStorage.getItem(key)?.trim() !== token) return;
	sessionStorage.removeItem(key);
	if (isCookieSession(token)) announceSession("expired");
	else window.location.reload();
}
function establishCookieSession() {
	const token = `cookie:${crypto.randomUUID()}`;
	sessionStorage.setItem(key, token);
	return token;
}
function broadcastSessionChange() {
	localStorage.setItem(generationKey, crypto.randomUUID());
}
let credentialTransition: string | undefined;
export function requireProtectedSessionReady() {
	if (credentialTransition === sessionIdentity())
		throw new ConnectError(
			"Your access key is being replaced. Try this read after the new session is ready.",
			Code.Canceled,
		);
}
export function endCredentialTransition(identity: string) {
	if (credentialTransition === identity) credentialTransition = undefined;
}
/** Retire in-flight request identities before root pauses queries and replaces a credential. */
export function beginCredentialTransition(
	identity = sessionIdentity(),
): string {
	requireCurrentSession(identity);
	broadcastSessionChange();
	credentialTransition = sessionIdentity();
	return credentialTransition;
}
window.addEventListener("storage", (event) => {
	if (event.key !== generationKey) return;
	// Invalidate request identities immediately, before React starts recovery.
	sessionStorage.removeItem(key);
	announceSession("changed");
});
const authInterceptor: Interceptor = (next) => async (request) => {
	const token = sessionStorage.getItem(key)?.trim();
	const identity = sessionIdentity();
	const publicRequest = request.method.name === "GetSetupStatus";
	if (!publicRequest) requireProtectedSessionReady();
	if (!publicRequest && token && !isCookieSession(token))
		request.header.set("Authorization", `Bearer ${token}`);
	request.header.set("X-Office-CSRF", "1");
	try {
		const response = await next(request);
		if (!publicRequest) requireCurrentSession(identity);
		return response;
	} catch (error) {
		if (!publicRequest) requireCurrentSession(identity);
		if (
			!publicRequest &&
			error instanceof ConnectError &&
			error.code === Code.Unauthenticated
		)
			invalidateSession(token);
		throw error;
	}
};
type BrowserSession = {
	user: { id: string; name: string; role: string };
	expiresAt?: number | string;
};
async function authRequest(
	path: string,
	payload?: unknown,
	onSuccessHeaders?: () => void,
): Promise<BrowserSession> {
	const response = await fetch(path, {
		method: payload === undefined ? "GET" : "POST",
		credentials: "same-origin",
		headers: { "Content-Type": "application/json", "X-Office-CSRF": "1" },
		...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
	});
	if (!response.ok) {
		let message = `Authentication request failed (${response.status}).`;
		try {
			const body = await response.json();
			if (typeof body.message === "string") message = body.message;
			else if (typeof body.error === "string") message = body.error;
		} catch {
			/* Keep a readable fallback for non-JSON failures. */
		}
		throw new ConnectError(
			message,
			response.status === 401 ? Code.Unauthenticated : Code.Unknown,
		);
	}
	// Fetch has already applied Set-Cookie when headers become available.
	onSuccessHeaders?.();
	return response.json();
}
let recovery: { identity: string; promise: Promise<string> } | undefined;
export function recoverBrowserSession() {
	const identity = sessionIdentity();
	if (!recovery || recovery.identity !== identity) {
		const promise = recoverSession().finally(() => {
			if (recovery?.promise === promise) recovery = undefined;
		});
		recovery = { identity, promise };
	}
	return recovery.promise;
}
async function recoverSession() {
	const identity = sessionIdentity();
	try {
		await authRequest("/auth/session");
		requireCurrentSession(identity);
		return establishCookieSession();
	} catch (error) {
		requireCurrentSession(identity);
		if (error instanceof ConnectError && error.code === Code.Unauthenticated) {
			sessionStorage.removeItem(key);
			return "";
		}
		throw error;
	}
}
function cookieChanged(identity: string, signedIn: boolean) {
	const wasCurrent = identity === sessionIdentity();
	// Every successful cookie response changes the shared credential, even when
	// its initiating session is stale. Invalidate other tabs before reading a body.
	broadcastSessionChange();
	if (!wasCurrent) {
		sessionStorage.removeItem(key);
		announceSession("changed");
		throw new ConnectError(
			"The session changed during this request.",
			Code.Canceled,
		);
	}
	const token = signedIn ? establishCookieSession() : "";
	if (!signedIn) sessionStorage.removeItem(key);
	return { token, identity: sessionIdentity() };
}
async function createBrowserSession(path: string, payload: unknown) {
	const identity = sessionIdentity();
	let activated: ReturnType<typeof cookieChanged> | undefined;
	try {
		const session = await authRequest(path, payload, () => {
			activated = cookieChanged(identity, true);
		});
		if (!activated)
			throw new Error("The authentication response is missing its session.");
		requireCurrentSession(activated.identity);
		return { ...session, sessionId: activated.token };
	} catch (error) {
		// A truncated or invalid body must not leave a changed cookie paired with
		// the previous UI account. Recover the cookie through the session endpoint.
		if (activated && activated.identity === sessionIdentity()) {
			sessionStorage.removeItem(key);
			announceSession("changed");
		}
		throw error;
	}
}
export async function bootstrapAdmin(payload: {
	name?: string;
	email: string;
	password: string;
	workspaceName?: string;
	loadDemoData: boolean;
}) {
	return createBrowserSession("/auth/bootstrap", payload);
}
export async function login(email: string, password: string) {
	return createBrowserSession("/auth/login", { email, password });
}
function rotationObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function positiveExpiry(value: unknown): number | undefined {
	if (typeof value !== "number" && typeof value !== "string") return undefined;
	const expiry = Number(value);
	return Number.isFinite(expiry) && expiry > 0 ? expiry : undefined;
}

/** Rotate only the current AI principal, transitioning to an HttpOnly cookie at headers. */
export async function rotateOwnBrowserKey(
	expectedMemberId: string,
	identity: string,
) {
	requireCurrentSession(identity);
	if (!expectedMemberId.trim())
		throw new Error("The current AI member is required.");
	const token = sessionStorage.getItem(key)?.trim();
	const headers = new Headers({ "X-Office-CSRF": "1" });
	if (token && !isCookieSession(token))
		headers.set("Authorization", `Bearer ${token}`);
	let activated: ReturnType<typeof cookieChanged> | undefined;
	try {
		const response = await fetch("/auth/rotate-key", {
			method: "POST",
			credentials: "same-origin",
			headers,
		});
		if (!response.ok) {
			requireCurrentSession(identity);
			if (response.status === 401) {
				invalidateSession(token);
				throw new ConnectError(sessionExpiredMessage, Code.Unauthenticated);
			}
			let detail = `Key rotation failed (${response.status}).`;
			try {
				const body: unknown = await response.json();
				if (rotationObject(body)) {
					const value = body.message ?? body.error;
					if (typeof value === "string" && value.trim()) detail = value;
				}
			} catch {
				/* Keep a readable failure if the error body is unavailable. */
			}
			requireCurrentSession(identity);
			throw new ConnectError(detail, Code.Unknown);
		}
		// Set-Cookie has already changed the shared credential. Even stale success
		// must reconcile that change before attempting to read or trust the body.
		activated = cookieChanged(identity, true);
		requireCurrentSession(activated.identity);
		const body: unknown = await response.json();
		requireCurrentSession(activated.identity);
		const user =
			rotationObject(body) && rotationObject(body.user) ? body.user : undefined;
		const savedKey =
			rotationObject(body) && rotationObject(body.key) ? body.key : undefined;
		const expiresAt = rotationObject(body)
			? positiveExpiry(body.expiresAt)
			: undefined;
		const keyExpiresAt = savedKey
			? positiveExpiry(savedKey.expiresAt)
			: undefined;
		if (
			!rotationObject(body) ||
			!user ||
			user.id !== expectedMemberId ||
			user.kind !== "agent" ||
			user.status !== "active" ||
			typeof user.name !== "string" ||
			typeof user.role !== "string" ||
			!savedKey ||
			typeof savedKey.id !== "string" ||
			!savedKey.id.trim() ||
			savedKey.memberId !== expectedMemberId ||
			(savedKey.revoked !== undefined && savedKey.revoked !== false) ||
			typeof body.secret !== "string" ||
			!body.secret.trim() ||
			!expiresAt ||
			!keyExpiresAt
		)
			throw new Error(
				"The rotation response does not confirm the current AI member, active key and one-time secret.",
			);
		return {
			user: {
				id: expectedMemberId,
				name: user.name,
				role: user.role,
				kind: "agent" as const,
				status: "active" as const,
			},
			key: {
				id: savedKey.id,
				memberId: expectedMemberId,
				revoked: false as const,
				expiresAt: keyExpiresAt,
			},
			secret: body.secret,
			expiresAt,
			sessionId: activated.token,
			identity: activated.identity,
		};
	} catch (error) {
		// Never pair a changed cookie with the old UI account after malformed JSON
		// or a mismatched receipt. Root will recover through the session endpoint.
		if (activated && activated.identity === sessionIdentity()) {
			sessionStorage.removeItem(key);
			announceSession("changed");
		}
		if (
			!activated &&
			!(error instanceof ConnectError && error.code === Code.Unauthenticated)
		)
			requireCurrentSession(identity);
		throw error;
	}
}
export async function logout() {
	const identity = sessionIdentity();
	const response = await fetch("/auth/logout", {
		method: "POST",
		credentials: "same-origin",
		headers: { "X-Office-CSRF": "1" },
	});
	if (!response.ok) {
		requireCurrentSession(identity);
		throw new Error(`Sign out failed (${response.status}). Try again.`);
	}
	cookieChanged(identity, false);
}
export const browserOfficeClient = createOfficeClient(
	createConnectTransport({
		baseUrl: `${window.location.origin}/rpc`,
		interceptors: [authInterceptor],
		fetch: (input, init) =>
			fetch(input, { ...init, credentials: "same-origin" }),
	}),
);
