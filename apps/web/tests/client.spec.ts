import { create } from "@bufbuild/protobuf";
import { Code, ConnectError, createRouterTransport } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { createOfficeClient } from "../src/api/client";
import {
	CustomerSchema,
	MemberSchema,
	OfficeService,
} from "../src/gen/office/v1/office_pb";

// These tests run in Node: importing the factory must never access window/storage.
test("focused reads unwrap their domain records and preserve request IDs", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getMember: (req) => ({ member: { id: req.id, name: "Ada" } }),
				getNotification: (req) => ({
					notification: {
						id: req.id,
						title: "Review request",
						status: "pending",
						revision: 3,
					},
				}),
				getProject: (req) => ({
					project: { id: req.id, name: "Launch", revision: 3 },
				}),
				getBoard: (req) => ({
					board: { id: req.id, name: "Main", revision: 2 },
				}),
				getTask: (req) => ({
					task: { id: req.id, title: "Review", revision: 5 },
				}),
				getReport: (req) => ({
					report: { id: req.id, revision: req.revision, title: "Findings" },
				}),
			}),
		),
	);
	expect(await api.getNotification("notification-4")).toMatchObject({
		id: "notification-4",
		title: "Review request",
		status: "pending",
		revision: 3,
	});
	expect(await api.getMember("member-1")).toMatchObject({
		id: "member-1",
		name: "Ada",
	});
	expect(await api.getProject("project-2")).toMatchObject({
		id: "project-2",
		name: "Launch",
		revision: 3,
	});
	expect(await api.getBoard("board-3")).toMatchObject({
		id: "board-3",
		name: "Main",
		revision: 2,
	});
	expect(await api.getTask("task-2")).toMatchObject({
		id: "task-2",
		title: "Review",
		revision: 5,
	});
	expect(await api.getReport("report-3", 4)).toMatchObject({
		id: "report-3",
		revision: 4,
		title: "Findings",
	});
});

for (const record of [
	"member",
	"notification",
	"project",
	"board",
	"task",
	"report",
] as const) {
	test(`missing ${record} never resolves as an absent record`, async () => {
		const api = createOfficeClient(
			createRouterTransport((router) =>
				router.service(OfficeService, {
					getMember: () => ({}),
					getNotification: () => ({}),
					getProject: () => ({}),
					getBoard: () => ({}),
					getTask: () => ({}),
					getReport: () => ({}),
				}),
			),
		);
		const read = {
			member: api.getMember,
			notification: api.getNotification,
			project: api.getProject,
			board: api.getBoard,
			task: api.getTask,
			report: api.getReport,
		}[record];
		await expect(read("missing")).rejects.toThrow(/missing/i);
	});
}

test("project, board and task saves forward the record revision", async () => {
	const forwarded: number[] = [];
	const project = {
		id: "project-1",
		name: "Launch",
		customerId: "",
		ownerId: "",
		status: "active",
		summary: "",
		targetDate: "",
		revision: 7,
	};
	const board = {
		id: "board-1",
		projectId: project.id,
		name: "Main",
		columns: ["Backlog"],
		revision: 4,
	};
	const task = {
		id: "task-1",
		projectId: project.id,
		boardId: board.id,
		column: "Backlog",
		title: "Review",
		description: "",
		assigneeId: "",
		priority: "medium",
		dueDate: "",
		revision: 9,
	};
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveProject: (req) => {
					forwarded.push(req.project?.revision ?? -1);
					return { project: req.project };
				},
				saveBoard: (req) => {
					forwarded.push(req.board?.revision ?? -1);
					return { board: req.board };
				},
				saveTask: (req) => {
					forwarded.push(req.task?.revision ?? -1);
					return { task: req.task };
				},
			}),
		),
	);

	expect(await api.saveProject(project)).toMatchObject({
		project: { id: project.id, revision: project.revision },
	});
	expect(await api.saveBoard(board)).toMatchObject({
		board: { id: board.id, revision: board.revision },
	});
	expect(await api.saveTask(task)).toMatchObject({
		task: { id: task.id, revision: task.revision },
	});
	expect(forwarded).toEqual([project.revision, board.revision, task.revision]);
});

test("project, board and task saves reject missing saved records", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveProject: () => ({}),
				saveBoard: () => ({}),
				saveTask: () => ({}),
			}),
		),
	);
	const project = {
		id: "",
		name: "Launch",
		customerId: "",
		ownerId: "",
		status: "active",
		summary: "",
		targetDate: "",
		revision: 0,
	};
	const board = {
		id: "",
		projectId: "project-1",
		name: "Main",
		columns: ["Backlog"],
		revision: 0,
	};
	const task = {
		id: "",
		projectId: "project-1",
		boardId: "board-1",
		column: "Backlog",
		title: "Review",
		description: "",
		assigneeId: "",
		priority: "medium",
		dueDate: "",
		revision: 0,
	};
	await expect(api.saveProject(project)).rejects.toThrow(/missing/i);
	await expect(api.saveBoard(board)).rejects.toThrow(/missing/i);
	await expect(api.saveTask(task)).rejects.toThrow(/missing/i);
});

test("notification writes reject empty fanout and missing update receipts", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				createNotification: () => ({ notifications: [] }),
				updateNotification: () => ({}),
			}),
		),
	);
	await expect(
		api.createNotification({
			requestId: "notification-create-1",
			title: "Review request",
			body: "Please review this item.",
			kind: "response_request",
			recipientIds: ["member-1"],
			sourceKind: "task",
			sourceId: "task-1",
		}),
	).rejects.toThrow();
	await expect(
		api.updateNotification({
			id: "notification-1",
			expectedRevision: 1,
			action: "read",
			claimId: "",
			note: "",
		}),
	).rejects.toThrow();
});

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
					member: { ...req.member, id: req.member?.id || "saved-member" },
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

test("member, self-profile and customer writes reject absent saved records", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveMember: () => ({}),
				saveProfile: () => ({}),
				saveCustomer: () => ({}),
			}),
		),
	);
	await expect
		.soft(api.saveMember(create(MemberSchema, { id: "sample-member" })))
		.rejects.toThrow(/missing/i);
	await expect
		.soft(api.saveProfile("Sample bio", "", ""))
		.rejects.toThrow(/missing/i);
	await expect
		.soft(api.saveCustomer(create(CustomerSchema, { id: "sample-customer" })))
		.rejects.toThrow(/missing/i);
});

test("member and customer updates reject receipts for another record", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveMember: () => ({ member: { id: "another-member" } }),
				saveCustomer: () => ({ customer: { id: "another-customer" } }),
			}),
		),
	);
	await expect
		.soft(api.saveMember(create(MemberSchema, { id: "sample-member" })))
		.rejects.toThrow(/different/i);
	await expect
		.soft(api.saveCustomer(create(CustomerSchema, { id: "sample-customer" })))
		.rejects.toThrow(/different/i);
});

test("RPC errors keep their status code", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				getNotification: () => {
					throw new ConnectError("Forbidden", Code.PermissionDenied);
				},
				getReport: () => {
					throw new ConnectError("Forbidden", Code.PermissionDenied);
				},
			}),
		),
	);
	await expect(api.getNotification("private")).rejects.toMatchObject({
		code: Code.PermissionDenied,
	});
	await expect(api.getReport("private")).rejects.toMatchObject({
		code: Code.PermissionDenied,
	});
});

for (const mode of ["signal", "timeout"] as const) {
	test(`focused reads forward ${mode} cancellation options`, async () => {
		const api = createOfficeClient(
			createRouterTransport((router) =>
				router.service(OfficeService, {
					getNotification: async (_req, context) => {
						await new Promise<void>((resolve) =>
							context.signal.addEventListener("abort", () => resolve(), {
								once: true,
							}),
						);
						return { notification: { id: "late" } };
					},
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
		const notificationPending = api.getNotification(
			"slow",
			mode === "signal" ? { signal: controller.signal } : { timeoutMs: 10 },
		);
		if (mode === "signal") controller.abort();
		await expect(pending).rejects.toMatchObject({
			code: mode === "signal" ? Code.Canceled : Code.DeadlineExceeded,
		});
		await expect(notificationPending).rejects.toMatchObject({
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
						reportId: req.reportId,
						reportRevision: req.reportRevision,
						reviewerId,
						status: "pending",
						revision: 1,
						requestId: req.requestId,
						note: req.note,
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
			{
				id: "reviewer-1",
				reportRevision: 3,
				revision: 1,
				requestId: "request-1",
				note: "Please check",
			},
			{
				id: "reviewer-2",
				reportRevision: 3,
				revision: 1,
				requestId: "request-1",
				note: "Please check",
			},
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
			revision: 0,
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
