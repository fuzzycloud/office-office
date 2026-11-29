import { randomUUID } from "node:crypto";
import { expect, type Office, test } from "./fixtures";

type Post = {
	id: string;
	connectionId: string;
	content: string;
	status: string;
	scheduledAt?: string;
	authorId?: string;
	revision?: number;
};

async function ok(
	office: Office,
	method: string,
	body: unknown,
	token: string,
) {
	const response = await office.rpc(method, body, token);
	expect(response.ok(), `${method} succeeds through the real RPC`).toBeTruthy();
	return response.json();
}

async function sampleChannel(office: Office) {
	// Demo bootstrap is an explicit RPC fixture; the channel is a labelled sample,
	// not a connected publishing provider or a synthetic transport response.
	const admin = await office.bootstrap(true);
	const workspace = await ok(office, "GetWorkspace", {}, admin.token);
	const channel = (
		workspace.connections as Array<{ id: string; demo?: boolean }>
	).find((item) => item.demo);
	expect(
		channel,
		"bootstrap returns an explicit sample social channel",
	).toBeTruthy();
	if (!channel) throw new Error("The RPC sample channel is missing");
	return { admin, channel };
}

async function snapshot(office: Office, admin: string, postId: string) {
	const workspace = await ok(office, "GetWorkspace", {}, admin);
	const feed = await ok(
		office,
		"ListActivity",
		{ module: "social", sourceKind: "post", sourceId: postId, pageSize: 100 },
		admin,
	);
	return {
		posts: workspace.posts as Post[],
		activity: workspace.activity,
		feed,
	};
}

test("guarded social saves replay original receipts without duplicating posts or activity after later edits and restart", async ({
	office,
}) => {
	const { admin, channel } = await sampleChannel(office);
	const manager = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample second social manager",
				email: "sample-social-manager20@example.test",
				kind: "human",
				role: "manager",
				status: "active",
			},
			password: "sample-social-manager20-password-123",
		},
		admin.token,
	);
	const managerSession = await ok(
		office,
		"Login",
		{
			email: manager.member.email,
			password: "sample-social-manager20-password-123",
		},
		"",
	);
	const id = randomUUID();
	const initial: Post = {
		id,
		connectionId: channel.id,
		content: "Sample guarded social first edition",
		status: "draft",
		revision: 0,
	};
	const create = { post: initial, expectedRevision: 0 };
	const before = await ok(office, "GetWorkspace", {}, admin.token);
	const first = (await ok(office, "SavePost", create, admin.token))
		.post as Post;
	expect(first).toMatchObject({
		id,
		revision: 1,
		content: initial.content,
		authorId: admin.user.id,
	});
	const created = await snapshot(office, admin.token, id);
	expect(created.posts).toHaveLength(before.posts.length + 1);
	expect(created.posts.filter((post) => post.id === id)).toHaveLength(1);
	expect(created.feed.totalCount).toBe(1);
	expect(created.activity).toHaveLength(before.activity.length + 1);
	// Treat the first committed response as lost: retry the unchanged original wire
	// request, not a request reconstructed from the receipt's generated fields.
	expect((await ok(office, "SavePost", create, admin.token)).post).toEqual(
		first,
	);
	expect(await snapshot(office, admin.token, id)).toEqual(created);
	const update = {
		post: { ...first, content: "Sample guarded social second edition" },
		expectedRevision: 1,
	};
	const second = (await ok(office, "SavePost", update, admin.token))
		.post as Post;
	expect(second).toMatchObject({
		id,
		revision: 2,
		content: update.post.content,
	});
	const third = (
		await ok(
			office,
			"SavePost",
			{
				post: { ...second, content: "Sample guarded social later edition" },
				expectedRevision: 2,
			},
			admin.token,
		)
	).post as Post;
	expect(third).toMatchObject({ id, revision: 3 });
	const latest = await snapshot(office, admin.token, id);
	expect(latest.posts).toHaveLength(created.posts.length);
	expect(latest.feed.totalCount).toBe(3);
	for (const [request, receipt] of [
		[create, first],
		[update, second],
	] as const) {
		expect((await ok(office, "SavePost", request, admin.token)).post).toEqual(
			receipt,
		);
		expect(await snapshot(office, admin.token, id)).toEqual(latest);
	}
	for (const [request, actor] of [
		[
			{
				...create,
				post: { ...initial, content: "Sample conflicting create intent" },
			},
			admin.token,
		],
		[
			{
				...update,
				post: { ...update.post, content: "Sample stale conflicting update" },
			},
			admin.token,
		],
		[create, managerSession.token],
		[update, managerSession.token],
	] as const) {
		const rejected = await office.rpc("SavePost", request, actor);
		expect(
			rejected.status(),
			"a changed intent or actor cannot claim the retained write",
		).toBe(409);
		expect(await snapshot(office, admin.token, id)).toEqual(latest);
	}
	await office.restart();
	expect(await snapshot(office, admin.token, id)).toEqual(latest);
	for (const [request, receipt] of [
		[create, first],
		[update, second],
	] as const) {
		expect((await ok(office, "SavePost", request, admin.token)).post).toEqual(
			receipt,
		);
		expect(await snapshot(office, admin.token, id)).toEqual(latest);
	}
	expect(
		(await snapshot(office, admin.token, id)).posts.find(
			(post) => post.id === id,
		),
	).toEqual(third);
});

test("legacy social callers keep blank-ID creation and known-ID updates while unknown nonblank IDs remain rejected", async ({
	office,
}) => {
	const { admin, channel } = await sampleChannel(office);
	const response = await ok(
		office,
		"SavePost",
		{
			post: {
				connectionId: channel.id,
				content: "Sample legacy social create",
				status: "draft",
			},
		},
		admin.token,
	);
	const first = response.post as Post;
	expect(first.id).toBeTruthy();
	expect(first.revision).toBe(1);
	const created = await snapshot(office, admin.token, first.id);
	const { revision: _observed, ...legacyPost } = first;
	const second = (
		await ok(
			office,
			"SavePost",
			{
				post: {
					...legacyPost,
					content: "Sample legacy social update without version fields",
				},
			},
			admin.token,
		)
	).post as Post;
	expect(second).toMatchObject({
		id: first.id,
		revision: 2,
		content: "Sample legacy social update without version fields",
	});
	const updated = await snapshot(office, admin.token, first.id);
	expect(updated.posts).toHaveLength(created.posts.length);
	expect(updated.posts.filter((post) => post.id === first.id)).toEqual([
		second,
	]);
	expect(updated.feed.totalCount).toBe(created.feed.totalCount + 1);
	const unknown = await office.rpc(
		"SavePost",
		{ post: { ...legacyPost, id: randomUUID() } },
		admin.token,
	);
	expect(unknown.status()).toBe(400);
	expect(await snapshot(office, admin.token, first.id)).toEqual(updated);
	await office.restart();
	expect(await snapshot(office, admin.token, first.id)).toEqual(updated);
});

test("retained social retries recheck the live Viewer role and revoked AI key", async ({
	office,
}) => {
	const { admin, channel } = await sampleChannel(office);
	const saved = await ok(
		office,
		"SaveMember",
		{
			member: {
				name: "Sample social AI manager",
				kind: "agent",
				role: "manager",
				status: "active",
			},
		},
		admin.token,
	);
	const exchanged = await ok(
		office,
		"ExchangeAgentKey",
		{ key: saved.secret },
		"",
	);
	const token = exchanged.token as string;
	const create = {
		post: {
			id: randomUUID(),
			connectionId: channel.id,
			content: "Sample AI guarded social draft",
			status: "draft",
			revision: 0,
		},
		expectedRevision: 0,
	};
	const first = (await ok(office, "SavePost", create, token)).post as Post;
	expect(first).toMatchObject({
		id: create.post.id,
		revision: 1,
		authorId: saved.member.id,
	});
	const viewer = await ok(
		office,
		"SaveMember",
		{ member: { ...saved.member, role: "viewer" } },
		admin.token,
	);
	expect(viewer.member.role).toBe("viewer");
	const readOnly = await ok(office, "GetWorkspace", {}, token);
	expect(readOnly.currentUser).toMatchObject({
		id: saved.member.id,
		role: "viewer",
	});
	const demoted = await snapshot(office, admin.token, first.id);
	for (const request of [
		create,
		{
			post: { ...first, content: "Sample denied Viewer edit" },
			expectedRevision: 1,
		},
	]) {
		expect((await office.rpc("SavePost", request, token)).status()).toBe(403);
		expect(await snapshot(office, admin.token, first.id)).toEqual(demoted);
	}
	await ok(
		office,
		"SaveMember",
		{ member: { ...saved.member, role: "manager" } },
		admin.token,
	);
	const restored = await snapshot(office, admin.token, first.id);
	expect((await ok(office, "SavePost", create, token)).post).toEqual(first);
	expect(await snapshot(office, admin.token, first.id)).toEqual(restored);
	await ok(office, "RevokeAgentKey", { id: saved.agentKey.id }, admin.token);
	const revoked = await snapshot(office, admin.token, first.id);
	expect((await office.rpc("SavePost", create, token)).status()).toBe(401);
	expect(await snapshot(office, admin.token, first.id)).toEqual(revoked);
});
