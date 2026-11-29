import { create } from "@bufbuild/protobuf";
import { createRouterTransport } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { createOfficeClient } from "../src/api/client";
import type { ScheduledPost } from "../src/api/types";
import {
	OfficeService,
	ScheduledPostSchema,
} from "../src/gen/office/v1/office_pb";

const id = "b6c9b333-72e7-4e30-919b-c026fd52b020";

test("social saves carry an explicitly observed revision, including guarded creation zero", async () => {
	const observed: Array<number | undefined> = [];
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				savePost: (request) => {
					observed.push(request.expectedRevision);
					return {
						post: {
							...request.post,
							revision: (request.post?.revision ?? 0) + 1,
						},
					};
				},
			}),
		),
	);
	const post = create(ScheduledPostSchema, {
		id,
		connectionId: "sample-channel",
		content: "Sample guarded post",
		status: "draft",
		revision: 0,
	});
	expect((await api.savePost(post)).post).toMatchObject({ id, revision: 1 });
	expect((await api.savePost({ ...post, revision: 7 })).post).toMatchObject({
		id,
		revision: 8,
	});
	expect(observed).toEqual([0, 7]);
});

test("social receipts must confirm the exact record, version and editable intent", async () => {
	const post = create(ScheduledPostSchema, {
		id,
		connectionId: "sample-channel",
		content: "Sample exact post intent",
		status: "queued",
		scheduledAt: "2026-10-20T21:30:00.000Z",
		revision: 3,
	});
	let saved: Partial<ScheduledPost> | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, { savePost: () => ({ post: saved }) }),
		),
	);
	for (const invalid of [
		undefined,
		{ ...post, id: "c2b6dcf1-bdf6-47da-a09b-47153233a020", revision: 4 },
		{ ...post, revision: 0 },
		{ ...post, revision: 3 },
		{ ...post, revision: 5 },
		{ ...post, revision: 4, content: "A different saved intent" },
		{ ...post, revision: 4, connectionId: "another-channel" },
		{ ...post, revision: 4, status: "draft" },
		{ ...post, revision: 4, scheduledAt: "2026-10-21T21:30:00.000Z" },
	]) {
		saved = invalid;
		await expect.soft(api.savePost(post)).rejects.toThrow();
	}
	saved = { ...post, revision: 4, authorId: "actual-server-writer" };
	expect((await api.savePost(post)).post).toMatchObject(saved);
});

test("legacy post inputs omit the optional guard and retain call cancellation options", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				savePost: (request) => {
					expect(request.expectedRevision).toBeUndefined();
					return { post: { ...request.post, id, revision: 1 } };
				},
			}),
		),
	);
	const legacy = {
		id: "",
		connectionId: "sample-channel",
		content: "Sample legacy call",
		status: "draft",
		scheduledAt: "",
		authorId: "",
	};
	expect((await api.savePost(legacy)).post).toMatchObject({ id, revision: 1 });
	const cancellation = new AbortController();
	cancellation.abort();
	await expect(
		api.savePost(legacy, { signal: cancellation.signal }),
	).rejects.toThrow();
});
