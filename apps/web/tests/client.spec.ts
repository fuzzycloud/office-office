import { Code, ConnectError, createRouterTransport } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { createOfficeClient } from "../src/api/client";
import { OfficeService } from "../src/gen/office/v1/office_pb";

// These tests run in Node: importing the factory must never access window/storage.
test("focused reads unwrap their domain records and preserve request IDs", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getMember: (req) => ({ member: { id: req.id, name: "Ada" } }),
				getTask: (req) => ({ task: { id: req.id, title: "Review" } }),
				getReport: (req) => ({
					report: { id: req.id, revision: req.revision, title: "Findings" },
				}),
			}),
		),
	);
	expect(await api.getMember("member-1")).toMatchObject({
		id: "member-1",
		name: "Ada",
	});
	expect(await api.getTask("task-2")).toMatchObject({
		id: "task-2",
		title: "Review",
	});
	expect(await api.getReport("report-3", 4)).toMatchObject({
		id: "report-3",
		revision: 4,
		title: "Findings",
	});
});

for (const record of ["member", "task", "report"] as const) {
	test(`missing ${record} never resolves as an absent record`, async () => {
		const api = createOfficeClient(
			createRouterTransport((router) =>
				router.service(OfficeService, {
					getMember: () => ({}),
					getTask: () => ({}),
					getReport: () => ({}),
				}),
			),
		);
		const read = {
			member: api.getMember,
			task: api.getTask,
			report: api.getReport,
		}[record];
		await expect(read("missing")).rejects.toThrow(/missing/i);
	});
}

test("list results retain totals and continuation offsets", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				listReports: (req) => ({
					reports: [{ id: `${req.projectId}:${req.offset}`, title: req.query }],
					totalCount: 37,
					nextOffset: req.offset + req.pageSize,
				}),
			}),
		),
	);
	expect(
		await api.listReports({
			query: "Research",
			status: "published",
			projectId: "p1",
			pageSize: 5,
			offset: 10,
		}),
	).toMatchObject({
		reports: [{ id: "p1:10", title: "Research" }],
		totalCount: 37,
		nextOffset: 15,
	});
});

test("member saves retain the one-time secret and agent key receipt", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveMember: (req) => ({
					member: req.member,
					agentKey: { id: "key-1" },
					secret: "one-time-key",
				}),
			}),
		),
	);
	expect(
		await api.saveMember({
			id: "",
			name: "Agent",
			email: "",
			jobTitle: "",
			department: "",
			bio: "",
			avatarUrl: "",
			role: "member",
			status: "active",
			access: [],
			kind: "agent",
		}),
	).toMatchObject({
		member: { name: "Agent" },
		agentKey: { id: "key-1" },
		secret: "one-time-key",
	});
});

test("RPC errors keep their status code", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getReport: () => {
					throw new ConnectError("Forbidden", Code.PermissionDenied);
				},
			}),
		),
	);
	await expect(api.getReport("private")).rejects.toMatchObject({
		code: Code.PermissionDenied,
	});
});

for (const mode of ["signal", "timeout"] as const) {
	test(`focused reads forward ${mode} cancellation options`, async () => {
		const api = createOfficeClient(
			createRouterTransport((router) =>
				router.service(OfficeService, {
					getMember: async (_req, context) => {
						await new Promise<void>((resolve) =>
							context.signal.addEventListener("abort", () => resolve(), {
								once: true,
							}),
						);
						return { member: { id: "late" } };
					},
				}),
			),
		);
		const controller = new AbortController();
		const pending = api.getMember(
			"slow",
			mode === "signal" ? { signal: controller.signal } : { timeoutMs: 10 },
		);
		if (mode === "signal") controller.abort();
		await expect(pending).rejects.toMatchObject({
			code: mode === "signal" ? Code.Canceled : Code.DeadlineExceeded,
		});
	});
}

test("conversation and review writes preserve their receipt envelopes", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveTaskComment: (req) => ({
					comment: {
						id: "comment-1",
						body: req.body,
						mentionIds: req.mentionIds,
						responseRecipientIds: req.responseRecipientIds,
					},
				}),
				saveProjectMessage: (req) => ({ message: req.message }),
				requestReportReview: (req) => ({
					reviews: req.reviewerIds.map((reviewerId) => ({
						id: reviewerId,
						reportRevision: req.reportRevision,
					})),
				}),
			}),
		),
	);
	expect(
		await api.saveTaskComment({
			taskId: "task-1",
			commentId: "",
			body: "Please review",
			expectedRevision: 0,
			mentionIds: ["member-1"],
			responseRecipientIds: ["member-1"],
		}),
	).toMatchObject({
		comment: {
			id: "comment-1",
			body: "Please review",
			mentionIds: ["member-1"],
			responseRecipientIds: ["member-1"],
		},
	});
	expect(
		await api.saveProjectMessage({
			projectId: "project-1",
			body: "Check findings",
			parentId: "",
			mentionIds: [],
			references: [{ kind: "report", id: "report-1", revision: 3 }],
			responseRecipientIds: [],
		}),
	).toMatchObject({
		message: {
			projectId: "project-1",
			body: "Check findings",
			references: [{ kind: "report", id: "report-1", revision: 3 }],
		},
	});
	expect(
		await api.requestReportReview(
			"report-1",
			3,
			["reviewer-1", "reviewer-2"],
			"request-1",
			"Please check",
		),
	).toMatchObject({
		reviews: [
			{ id: "reviewer-1", reportRevision: 3 },
			{ id: "reviewer-2", reportRevision: 3 },
		],
	});
});

test("task conversion retains both the source message and new task", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				createTaskFromMessage: (req) => ({
					message: { id: req.messageId, revision: req.expectedRevision },
					task: req.task,
				}),
			}),
		),
	);
	expect(
		await api.createTaskFromMessage("message-1", 2, {
			id: "",
			projectId: "project-1",
			boardId: "board-1",
			column: "Ready",
			title: "Investigate",
			description: "",
			assigneeId: "",
			priority: "normal",
			dueDate: "",
		}),
	).toMatchObject({
		message: { id: "message-1", revision: 2 },
		task: { title: "Investigate", projectId: "project-1" },
	});
});

test("a malformed workspace cannot become usable authenticated state", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getWorkspace: () => ({ settings: { name: "Office" } }),
			}),
		),
	);
	await expect(api.getWorkspace()).rejects.toThrow(/missing/i);
});
