import {
	createHmac,
	createPublicKey,
	createVerify,
	generateKeyPairSync,
	randomBytes,
} from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type GitHubProviderState = {
	installationState: "active" | "suspended" | "revoked";
	repositoryAvailable: boolean;
	visibility: "private" | "public";
	repositorySelection: "selected" | "all";
	issuesPermission: "read" | "write" | "";
};

export type GitHubProviderRequest = {
	method: string;
	path: string;
	repositoryIds?: string[];
	permissions?: Record<string, string>;
};

export type GitHubProvider = {
	url: string;
	environment: Record<string, string>;
	state: GitHubProviderState;
	requests: GitHubProviderRequest[];
	installationId: 7n;
	repositoryId: 11n;
	sign(body: string | Buffer): string;
	containsSecret(value: string): boolean;
	failNext(path: string, status?: number): void;
	close(): Promise<void>;
};

type InstallationToken = {
	repositoryIds?: Set<string>;
	permissions: Record<string, string>;
};

type AccessTokenRequest = {
	repository_ids?: unknown;
	permissions?: unknown;
};

const clientId = "sample-client";
const account = {
	id: 9,
	login: "sample-org",
	type: "Organization",
};
const repository = {
	id: 11,
	full_name: "sample-org/sample-github-project",
	visibility: "private" as "private" | "public",
	html_url: "https://github.com/sample-org/sample-github-project",
	has_issues: true,
	archived: false,
	disabled: false,
};
const json = (response: ServerResponse, status: number, value: unknown) => {
	response.writeHead(status, {
		"Content-Type": "application/json",
		"Cache-Control": "no-store",
	});
	response.end(JSON.stringify(value));
};

function readJson(request: IncomingMessage): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		let length = 0;
		request.on("data", (chunk: Buffer | string) => {
			const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			length += bytes.length;
			if (length > 1024 * 1024) {
				reject(new Error("request body too large"));
				request.destroy();
				return;
			}
			chunks.push(bytes);
		});
		request.on("end", () => {
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown);
			} catch {
				reject(new Error("invalid JSON"));
			}
		});
		request.on("error", reject);
	});
}

function recordStringMap(value: unknown): Record<string, string> | undefined {
	if (!value || typeof value !== "object" || Array.isArray(value)) return;
	const result: Record<string, string> = {};
	for (const [key, item] of Object.entries(value)) {
		if (typeof item !== "string") return;
		result[key] = item;
	}
	return result;
}

export async function createGitHubProvider(): Promise<GitHubProvider> {
	const directory = await mkdtemp(join(tmpdir(), "office-office-github-"));
	const privateKeyFile = join(directory, "app-private-key.pem");
	const webhookSecretFile = join(directory, "webhook-secret");
	const { privateKey, publicKey } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
		publicKeyEncoding: { type: "spki", format: "pem" },
		privateKeyEncoding: { type: "pkcs8", format: "pem" },
	});
	const webhookSecret = randomBytes(32).toString("hex");
	await writeFile(privateKeyFile, privateKey, { mode: 0o600 });
	await writeFile(webhookSecretFile, webhookSecret, { mode: 0o600 });
	const verifyKey = createPublicKey(publicKey);
	const secretValues = new Set<string>([privateKey, webhookSecret]);
	const tokens = new Map<string, InstallationToken>();
	const state: GitHubProviderState = {
		installationState: "active",
		repositoryAvailable: true,
		visibility: "private",
		repositorySelection: "selected",
		issuesPermission: "write",
	};
	const requests: GitHubProviderRequest[] = [];
	const failures = new Map<string, number>();

	function installation() {
		return {
			id: 7,
			app_id: 42,
			account,
			repository_selection: state.repositorySelection,
			permissions: state.issuesPermission
				? { metadata: "read", issues: state.issuesPermission }
				: { metadata: "read" },
			suspended_at:
				state.installationState === "suspended" ? "2026-01-01T00:00:00Z" : null,
		};
	}

	function repositoryMetadata() {
		return { ...repository, visibility: state.visibility };
	}

	function validAppJwt(value: string | undefined): boolean {
		if (!value) return false;
		secretValues.add(value);
		const parts = value.split(".");
		if (parts.length !== 3) return false;
		try {
			const header = JSON.parse(
				Buffer.from(parts[0], "base64url").toString("utf8"),
			) as {
				alg?: unknown;
			};
			const claims = JSON.parse(
				Buffer.from(parts[1], "base64url").toString("utf8"),
			) as {
				iss?: unknown;
				iat?: unknown;
				exp?: unknown;
			};
			const now = Math.floor(Date.now() / 1000);
			if (
				header.alg !== "RS256" ||
				claims.iss !== clientId ||
				typeof claims.iat !== "number" ||
				typeof claims.exp !== "number" ||
				claims.iat < now - 600 ||
				claims.iat > now + 30 ||
				claims.exp <= now ||
				claims.exp > now + 600 ||
				claims.exp <= claims.iat
			)
				return false;
			const verifier = createVerify("RSA-SHA256");
			verifier.update(`${parts[0]}.${parts[1]}`);
			verifier.end();
			return verifier.verify(verifyKey, Buffer.from(parts[2], "base64url"));
		} catch {
			return false;
		}
	}

	function bearer(request: IncomingMessage) {
		const value = request.headers.authorization;
		if (!value?.startsWith("Bearer ")) return undefined;
		return value.slice("Bearer ".length);
	}

	function validInstallationToken(
		value: string | undefined,
		repositoryId?: string,
		permission?: "read" | "write",
	): InstallationToken | undefined {
		if (!value) return;
		secretValues.add(value);
		if (state.installationState !== "active") return;
		const token = tokens.get(value);
		if (!token) return;
		if (
			repositoryId &&
			token.repositoryIds &&
			!token.repositoryIds.has(repositoryId)
		)
			return;
		if (
			permission &&
			!["read", "write"].includes(token.permissions.issues ?? "")
		)
			return;
		if (permission === "write" && token.permissions.issues !== "write") return;
		return token;
	}

	const server = createServer(async (request, response) => {
		const method = request.method ?? "GET";
		const path = request.url ?? "/";
		const url = new URL(path, "http://127.0.0.1");
		const entry: GitHubProviderRequest = { method, path };
		requests.push(entry);
		const failure = failures.get(path) ?? failures.get(url.pathname);
		if (failure !== undefined) {
			failures.delete(path);
			failures.delete(url.pathname);
			json(response, failure, {
				message: "Sample provider temporarily unavailable",
			});
			return;
		}

		if (method === "GET" && url.pathname === "/app/installations") {
			if (!validAppJwt(bearer(request))) {
				json(response, 401, { message: "Bad credentials" });
				return;
			}
			const installations =
				state.installationState === "revoked" ? [] : [installation()];
			json(response, 200, installations);
			return;
		}

		const installationMatch = url.pathname.match(
			/^\/app\/installations\/(\d+)$/,
		);
		if (method === "GET" && installationMatch) {
			if (!validAppJwt(bearer(request))) {
				json(response, 401, { message: "Bad credentials" });
				return;
			}
			if (
				installationMatch[1] !== "7" ||
				state.installationState === "revoked"
			) {
				json(response, 404, { message: "Not Found" });
				return;
			}
			json(response, 200, installation());
			return;
		}

		const tokenMatch = url.pathname.match(
			/^\/app\/installations\/(\d+)\/access_tokens$/,
		);
		if (method === "POST" && tokenMatch) {
			if (!validAppJwt(bearer(request))) {
				json(response, 401, { message: "Bad credentials" });
				return;
			}
			if (tokenMatch[1] !== "7" || state.installationState !== "active") {
				json(response, 404, { message: "Not Found" });
				return;
			}
			let value: AccessTokenRequest;
			try {
				value = (await readJson(request)) as AccessTokenRequest;
			} catch {
				json(response, 400, { message: "Invalid request" });
				return;
			}
			const permissions = recordStringMap(value.permissions);
			entry.permissions = permissions;
			const requestedRepositories = value.repository_ids;
			if (Array.isArray(requestedRepositories)) {
				entry.repositoryIds = requestedRepositories.map(String);
			}
			const repositoryIds = Array.isArray(requestedRepositories)
				? requestedRepositories.map(String)
				: undefined;
			const issues = permissions?.issues;
			if (
				permissions?.metadata !== "read" ||
				Object.keys(permissions).some(
					(key) => !["metadata", "issues"].includes(key),
				) ||
				(issues !== undefined && !["read", "write"].includes(issues)) ||
				(issues === "write" && state.issuesPermission !== "write") ||
				(issues === "read" &&
					!["read", "write"].includes(state.issuesPermission)) ||
				(repositoryIds !== undefined &&
					(repositoryIds.length !== 1 || repositoryIds[0] !== "11"))
			) {
				json(response, 422, { message: "Requested permissions unavailable" });
				return;
			}
			const token = `sample-installation-token-${randomBytes(24).toString("hex")}`;
			secretValues.add(token);
			tokens.set(token, {
				repositoryIds: repositoryIds ? new Set(repositoryIds) : undefined,
				permissions,
			});
			json(response, 201, {
				token,
				expires_at: new Date(Date.now() + 59 * 60 * 1000).toISOString(),
				permissions,
				...(repositoryIds ? { repositories: [repositoryMetadata()] } : {}),
			});
			return;
		}

		if (method === "GET" && url.pathname === "/installation/repositories") {
			const token = validInstallationToken(bearer(request));
			if (token?.permissions.metadata !== "read") {
				json(response, 401, { message: "Bad credentials" });
				return;
			}
			if (!url.searchParams.has("per_page") || !url.searchParams.has("page")) {
				json(response, 400, { message: "Pagination required" });
				return;
			}
			const available =
				state.repositoryAvailable && state.installationState === "active";
			const page = url.searchParams.get("page");
			const repositories =
				available && page === "1" ? [repositoryMetadata()] : [];
			json(response, 200, {
				total_count: available ? 1 : 0,
				repositories,
			});
			return;
		}

		const repositoryMatch = url.pathname.match(/^\/repositories\/(\d+)$/);
		if (method === "GET" && repositoryMatch) {
			const token = validInstallationToken(
				bearer(request),
				repositoryMatch[1],
				"read",
			);
			if (!token) {
				json(response, 401, { message: "Bad credentials" });
				return;
			}
			if (
				repositoryMatch[1] !== "11" ||
				!state.repositoryAvailable ||
				state.installationState !== "active"
			) {
				json(response, 404, { message: "Not Found" });
				return;
			}
			json(response, 200, repositoryMetadata());
			return;
		}

		json(response, 404, { message: "Not Found" });
	});

	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	const address = server.address();
	if (!address || typeof address === "string") {
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await rm(directory, { recursive: true, force: true });
		throw new Error("GitHub sample provider did not bind a loopback port");
	}
	const url = `http://127.0.0.1:${address.port}`;
	let closed = false;

	return {
		url,
		environment: {
			OFFICE_GITHUB_APP_ID: "42",
			OFFICE_GITHUB_CLIENT_ID: clientId,
			OFFICE_GITHUB_APP_SLUG: "sample-office-app",
			OFFICE_GITHUB_PRIVATE_KEY_FILE: privateKeyFile,
			OFFICE_GITHUB_WEBHOOK_SECRET_FILE: webhookSecretFile,
			OFFICE_GITHUB_TEST_API_URL: url,
		},
		state,
		requests,
		installationId: 7n,
		repositoryId: 11n,
		sign(body) {
			const raw = Buffer.isBuffer(body) ? body : Buffer.from(body);
			return `sha256=${createHmac("sha256", webhookSecret).update(raw).digest("hex")}`;
		},
		containsSecret(value) {
			return [...secretValues].some(
				(secret) => secret.length > 0 && value.includes(secret),
			);
		},
		failNext(path, status = 503) {
			failures.set(path, status);
		},
		async close() {
			if (closed) return;
			closed = true;
			await new Promise<void>((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
			});
			tokens.clear();
			secretValues.clear();
			await rm(directory, { recursive: true, force: true });
		},
	};
}
