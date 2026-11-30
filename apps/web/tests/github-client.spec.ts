import { create } from "@bufbuild/protobuf";
import { createRouterTransport } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { createOfficeClient } from "../src/api/client";
import {
	type GitHubConnection,
	GitHubConnectionSchema,
	GitHubInstallationSchema,
	GitHubRepositorySchema,
	OfficeService,
} from "../src/gen/office/v1/office_pb";

const fields = ["title", "description", "state"];
const sampleInstallation = create(GitHubInstallationSchema, { id: 11n });
const sampleRepository = create(GitHubRepositorySchema, {
	id: 22n,
	fullName: "sample/repository",
	visibility: "private",
});
const connect = {
	projectId: "sample-project",
	installationId: 11n,
	repositoryId: 22n,
	expectedRevision: 3,
};
const grant = {
	projectId: connect.projectId,
	repositoryId: 22n,
	expectedRevision: 3,
	memberIds: ["sample-agent", "sample-human"],
	visibility: "private",
	outboundFields: fields,
};
function connection() {
	return create(GitHubConnectionSchema, {
		projectId: connect.projectId,
		installation: sampleInstallation,
		repository: sampleRepository,
		status: "connected",
		revision: 4,
		publisherIds: [],
		outboundFields: fields,
	});
}

test("GitHub connection reads preserve absence and reject another project's record", async () => {
	let receipt: GitHubConnection | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getGitHubConnection: (request) => {
					expect(request.projectId).toBe(connect.projectId);
					return { connection: receipt };
				},
			}),
		),
	);
	expect(await api.getGitHubConnection(connect.projectId)).toBeUndefined();
	receipt = { ...connection(), projectId: "other-project" };
	await expect(api.getGitHubConnection(connect.projectId)).rejects.toThrow();
	receipt = connection();
	expect(await api.getGitHubConnection(connect.projectId)).toMatchObject(
		receipt,
	);
});

test("GitHub connect confirms selected IDs, revision, exported fields and read-only access", async () => {
	let receipt: GitHubConnection | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				connectGitHubRepository: (request) => {
					expect(request).toMatchObject(connect);
					return { connection: receipt };
				},
			}),
		),
	);
	for (const invalid of [
		undefined,
		{ ...connection(), projectId: "other" },
		{
			...connection(),
			installation: { ...sampleInstallation, id: 99n },
		},
		{ ...connection(), repository: { ...sampleRepository, id: 99n } },
		{ ...connection(), revision: 3 },
		{ ...connection(), status: "unavailable" },
		{ ...connection(), publisherIds: ["unexpected-agent"] },
		{ ...connection(), outboundFields: [] },
	]) {
		receipt = invalid;
		await expect.soft(api.connectGitHubRepository(connect)).rejects.toThrow();
	}
	receipt = connection();
	expect(await api.connectGitHubRepository(connect)).toMatchObject(receipt);
});

test("GitHub publishing grant confirms exact members and acknowledged repository boundary", async () => {
	let receipt: GitHubConnection | undefined;
	const valid = {
		...connection(),
		publisherIds: [...grant.memberIds].reverse(),
	};
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				setGitHubPublishers: (request) => {
					expect(request).toMatchObject(grant);
					return { connection: receipt };
				},
			}),
		),
	);
	for (const invalid of [
		undefined,
		{ ...valid, projectId: "other" },
		{ ...valid, publisherIds: ["sample-agent"] },
		{ ...valid, publisherIds: ["sample-agent", "sample-agent"] },
		{ ...valid, publisherIds: [...grant.memberIds, "extra"] },
		{ ...valid, repository: { ...sampleRepository, id: 99n } },
		{ ...valid, repository: { ...sampleRepository, visibility: "public" } },
		{ ...valid, outboundFields: ["title"] },
		{ ...valid, revision: 3 },
		{ ...valid, status: "suspended" },
	]) {
		receipt = invalid;
		await expect.soft(api.setGitHubPublishers(grant)).rejects.toThrow();
	}
	receipt = valid;
	expect(await api.setGitHubPublishers(grant)).toMatchObject(valid);
});

test("GitHub revoke confirms empty publishers and permits the cleared idempotent revision", async () => {
	let receipt = connection();
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				setGitHubPublishers: () => ({ connection: receipt }),
			}),
		),
	);
	const revoke = { ...grant, memberIds: [] };
	for (const revision of [4, 3]) {
		receipt = { ...connection(), revision };
		expect((await api.setGitHubPublishers(revoke)).publisherIds).toEqual([]);
	}
	receipt = { ...connection(), revision: 3, publisherIds: ["sample-agent"] };
	await expect(api.setGitHubPublishers(revoke)).rejects.toThrow();
	receipt = { ...connection(), revision: 2 };
	await expect(api.setGitHubPublishers(revoke)).rejects.toThrow();
});

test("GitHub disconnect requires disconnected state with cleared publishers", async () => {
	let receipt: GitHubConnection | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				disconnectGitHubRepository: (request) => {
					expect(request).toMatchObject({
						projectId: connect.projectId,
						expectedRevision: 3,
					});
					return { connection: receipt };
				},
			}),
		),
	);
	for (const invalid of [
		undefined,
		connection(),
		{ ...connection(), status: "disconnected", publisherIds: ["sample-agent"] },
		{ ...connection(), status: "disconnected", projectId: "other" },
		{ ...connection(), status: "disconnected", revision: 2 },
	]) {
		receipt = invalid;
		await expect
			.soft(api.disconnectGitHubRepository(connect.projectId, 3))
			.rejects.toThrow();
	}
	for (const revision of [4, 3]) {
		receipt = { ...connection(), revision, status: "disconnected" };
		expect(
			await api.disconnectGitHubRepository(connect.projectId, 3),
		).toMatchObject(receipt);
	}
});

test("GitHub refresh accepts verified unavailable states without inventing connected success", async () => {
	let receipt: GitHubConnection | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				refreshGitHubConnection: () => ({ connection: receipt }),
			}),
		),
	);
	for (const status of [
		"connected",
		"unavailable",
		"suspended",
		"revoked",
		"repository_unavailable",
		"permission_changed",
		"needs_verification",
	]) {
		receipt = { ...connection(), status };
		expect(
			(await api.refreshGitHubConnection(connect.projectId, 3)).status,
		).toBe(status);
	}
	for (const invalid of [
		undefined,
		{ ...connection(), projectId: "other" },
		{ ...connection(), revision: 3 },
		{ ...connection(), status: "invented" },
		{ ...connection(), installation: undefined },
		{ ...connection(), status: "revoked", publisherIds: ["sample-agent"] },
	]) {
		receipt = invalid;
		await expect
			.soft(api.refreshGitHubConnection(connect.projectId, 3))
			.rejects.toThrow();
	}
});

test("GitHub lists retain empty pages, pagination, status disclosure and call headers", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getGitHubStatus: (_, context) => {
					expect(context.requestHeader.get("x-sample")).toBe("yes");
					return {
						configured: false,
						disclosure: "Sample disclosure",
						outboundFields: fields,
					};
				},
				listGitHubInstallations: (request) => {
					expect(request.page).toBe(2);
					return { installations: [], nextPage: 3 };
				},
				listGitHubRepositories: (request) => {
					expect(request).toMatchObject({ installationId: 11n, page: 3 });
					return { repositories: [], nextPage: 4 };
				},
				listGitHubAudit: (request) => {
					expect(request).toMatchObject({
						projectId: connect.projectId,
						pageSize: 10,
						offset: 20,
					});
					return { entries: [], totalCount: 25, nextOffset: 25 };
				},
			}),
		),
	);
	expect(
		await api.getGitHubStatus({ headers: { "x-sample": "yes" } }),
	).toMatchObject({
		configured: false,
		disclosure: "Sample disclosure",
		outboundFields: fields,
	});
	expect(await api.listGitHubInstallations(2)).toMatchObject({
		installations: [],
		nextPage: 3,
	});
	expect(await api.listGitHubRepositories(11n, 3)).toMatchObject({
		repositories: [],
		nextPage: 4,
	});
	expect(await api.listGitHubAudit(connect.projectId, 10, 20)).toMatchObject({
		entries: [],
		totalCount: 25,
		nextOffset: 25,
	});
});

test("all named GitHub operations preserve caller cancellation", async () => {
	const api = createOfficeClient(createRouterTransport(() => {}));
	const controller = new AbortController();
	controller.abort();
	const options = { signal: controller.signal };
	for (const call of [
		() => api.getGitHubStatus(options),
		() => api.listGitHubInstallations(1, options),
		() => api.listGitHubRepositories(11n, 1, options),
		() => api.getGitHubConnection(connect.projectId, options),
		() => api.connectGitHubRepository(connect, options),
		() => api.setGitHubPublishers(grant, options),
		() => api.disconnectGitHubRepository(connect.projectId, 3, options),
		() => api.refreshGitHubConnection(connect.projectId, 3, options),
		() => api.listGitHubAudit(connect.projectId, 10, 0, options),
	]) {
		await expect.soft(call()).rejects.toMatchObject({ code: 1 });
	}
});
