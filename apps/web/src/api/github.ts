import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	type ConnectGitHubRepositoryRequest,
	ConnectGitHubRepositoryRequestSchema,
	DisconnectGitHubRepositoryRequestSchema,
	GetGitHubConnectionRequestSchema,
	GetGitHubStatusRequestSchema,
	type GitHubConnection,
	ListGitHubAuditRequestSchema,
	ListGitHubInstallationsRequestSchema,
	ListGitHubRepositoriesRequestSchema,
	type OfficeService,
	RefreshGitHubConnectionRequestSchema,
	type SetGitHubPublishersRequest,
	SetGitHubPublishersRequestSchema,
} from "../gen/office/v1/office_pb";

export type GitHubConnectInput = Omit<
	ConnectGitHubRepositoryRequest,
	"$typeName"
>;
export type GitHubPublishersInput = Omit<
	SetGitHubPublishersRequest,
	"$typeName"
>;

const outboundFields = ["title", "description", "state"];
const statuses = new Set([
	"connected",
	"disconnected",
	"suspended",
	"revoked",
	"repository_unavailable",
	"permission_changed",
	"unavailable",
	"needs_verification",
]);

function sameMembers(actual: string[], expected: string[]) {
	return (
		actual.length === expected.length &&
		new Set(actual).size === actual.length &&
		new Set(expected).size === expected.length &&
		actual.every((value) => expected.includes(value))
	);
}

function confirmedConnection(
	connection: GitHubConnection | undefined,
	projectId: string,
): GitHubConnection {
	if (
		!connection ||
		!projectId ||
		connection.projectId !== projectId ||
		!connection.installation ||
		connection.installation.id <= 0n ||
		!connection.repository ||
		connection.repository.id <= 0n ||
		!connection.revision ||
		!statuses.has(connection.status) ||
		!sameMembers(connection.outboundFields, outboundFields) ||
		!sameMembers(connection.publisherIds, connection.publisherIds) ||
		connection.publisherIds.some((id) => !id.trim()) ||
		(connection.status !== "connected" && connection.publisherIds.length > 0)
	)
		throw new Error(
			"The GitHub response does not confirm the selected project connection.",
		);
	return connection;
}

function confirmRevision(
	connection: GitHubConnection,
	expectedRevision: number,
	allowClearedRepeat = false,
) {
	if (
		connection.revision !== expectedRevision + 1 &&
		!(allowClearedRepeat && connection.revision === expectedRevision)
	)
		throw new Error(
			"The GitHub response does not confirm the submitted revision.",
		);
}

/** GitHub operations share the ordinary authenticated RPC transport. */
export function createGitHubApi(client: Client<typeof OfficeService>) {
	async function getGitHubStatus(options?: CallOptions) {
		return client.getGitHubStatus(
			create(GetGitHubStatusRequestSchema),
			options,
		);
	}

	async function listGitHubInstallations(page = 1, options?: CallOptions) {
		return client.listGitHubInstallations(
			create(ListGitHubInstallationsRequestSchema, { page }),
			options,
		);
	}

	async function listGitHubRepositories(
		installationId: bigint,
		page = 1,
		options?: CallOptions,
	) {
		return client.listGitHubRepositories(
			create(ListGitHubRepositoriesRequestSchema, { installationId, page }),
			options,
		);
	}

	async function getGitHubConnection(projectId: string, options?: CallOptions) {
		const { connection } = await client.getGitHubConnection(
			create(GetGitHubConnectionRequestSchema, { projectId }),
			options,
		);
		return connection === undefined
			? undefined
			: confirmedConnection(connection, projectId);
	}

	async function connectGitHubRepository(
		input: GitHubConnectInput,
		options?: CallOptions,
	) {
		const submitted = create(ConnectGitHubRepositoryRequestSchema, input);
		const response = await client.connectGitHubRepository(submitted, options);
		const connection = confirmedConnection(
			response.connection,
			submitted.projectId,
		);
		confirmRevision(connection, submitted.expectedRevision);
		if (
			connection.installation?.id !== submitted.installationId ||
			connection.repository?.id !== submitted.repositoryId ||
			connection.status !== "connected" ||
			connection.publisherIds.length > 0
		)
			throw new Error(
				"The GitHub response does not confirm a read-only connection to the selected repository.",
			);
		return connection;
	}

	async function setGitHubPublishers(
		input: GitHubPublishersInput,
		options?: CallOptions,
	) {
		const submitted = create(SetGitHubPublishersRequestSchema, input);
		const response = await client.setGitHubPublishers(submitted, options);
		const connection = confirmedConnection(
			response.connection,
			submitted.projectId,
		);
		const cleared =
			submitted.memberIds.length === 0 && connection.publisherIds.length === 0;
		confirmRevision(connection, submitted.expectedRevision, cleared);
		if (
			!sameMembers(connection.publisherIds, submitted.memberIds) ||
			(submitted.memberIds.length > 0 &&
				(connection.status !== "connected" ||
					connection.repository?.id !== submitted.repositoryId ||
					connection.repository?.visibility !== submitted.visibility ||
					!sameMembers(connection.outboundFields, submitted.outboundFields)))
		)
			throw new Error(
				"The GitHub response does not confirm the exact publishers and acknowledged repository.",
			);
		return connection;
	}

	async function disconnectGitHubRepository(
		projectId: string,
		expectedRevision: number,
		options?: CallOptions,
	) {
		const response = await client.disconnectGitHubRepository(
			create(DisconnectGitHubRepositoryRequestSchema, {
				projectId,
				expectedRevision,
			}),
			options,
		);
		const connection = confirmedConnection(response.connection, projectId);
		if (
			connection.status !== "disconnected" ||
			connection.publisherIds.length > 0
		)
			throw new Error(
				"The GitHub response does not confirm disconnection and cleared publishing access.",
			);
		confirmRevision(connection, expectedRevision, true);
		return connection;
	}

	async function refreshGitHubConnection(
		projectId: string,
		expectedRevision: number,
		options?: CallOptions,
	) {
		const response = await client.refreshGitHubConnection(
			create(RefreshGitHubConnectionRequestSchema, {
				projectId,
				expectedRevision,
			}),
			options,
		);
		const connection = confirmedConnection(response.connection, projectId);
		confirmRevision(connection, expectedRevision);
		if (connection.status === "disconnected")
			throw new Error(
				"The GitHub response does not confirm a refreshed connection.",
			);
		return connection;
	}

	async function listGitHubAudit(
		projectId: string,
		pageSize = 25,
		offset = 0,
		options?: CallOptions,
	) {
		return client.listGitHubAudit(
			create(ListGitHubAuditRequestSchema, { projectId, pageSize, offset }),
			options,
		);
	}

	return {
		getGitHubStatus,
		listGitHubInstallations,
		listGitHubRepositories,
		getGitHubConnection,
		connectGitHubRepository,
		setGitHubPublishers,
		disconnectGitHubRepository,
		refreshGitHubConnection,
		listGitHubAudit,
	};
}
