import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	BoardSchema,
	CreateTaskFromMessageRequestSchema,
	DeleteProjectMessageRequestSchema,
	DeleteTaskCommentRequestSchema,
	GetTaskRequestSchema,
	ListProjectDiscussionRequestSchema,
	ListTaskDiscussionRequestSchema,
	type OfficeService,
	ProjectMessageSchema,
	ProjectSchema,
	SaveBoardRequestSchema,
	SaveProjectMessageRequestSchema,
	SaveProjectRequestSchema,
	SaveTaskCommentRequestSchema,
	SaveTaskRequestSchema,
	TaskSchema,
} from "../gen/office/v1/office_pb";
import type { Board, Project, RecordReference, Task } from "./types";

export function createProjectsApi(client: Client<typeof OfficeService>) {
	async function saveProject(project: Project, options?: CallOptions) {
		return client.saveProject(
			create(SaveProjectRequestSchema, {
				project: create(ProjectSchema, project),
			}),
			options,
		);
	}

	async function saveBoard(board: Board, options?: CallOptions) {
		return client.saveBoard(
			create(SaveBoardRequestSchema, { board: create(BoardSchema, board) }),
			options,
		);
	}

	async function saveTask(task: Task, options?: CallOptions) {
		return client.saveTask(
			create(SaveTaskRequestSchema, { task: create(TaskSchema, task) }),
			options,
		);
	}

	async function listTaskDiscussion(taskId: string, options?: CallOptions) {
		return client.listTaskDiscussion(
			create(ListTaskDiscussionRequestSchema, { taskId }),
			options,
		);
	}

	async function saveTaskComment(
		input: {
			taskId: string;
			commentId: string;
			body: string;
			expectedRevision: number;
			parentId?: string;
			mentionIds?: string[];
			references?: RecordReference[];
			responseRecipientIds?: string[];
		},
		options?: CallOptions,
	) {
		return client.saveTaskComment(
			create(SaveTaskCommentRequestSchema, input),
			options,
		);
	}

	async function deleteTaskComment(
		input: {
			taskId: string;
			commentId: string;
			expectedRevision: number;
		},
		options?: CallOptions,
	) {
		return client.deleteTaskComment(
			create(DeleteTaskCommentRequestSchema, input),
			options,
		);
	}

	async function listProjectDiscussion(
		projectId: string,
		options?: CallOptions,
	) {
		return client.listProjectDiscussion(
			create(ListProjectDiscussionRequestSchema, { projectId }),
			options,
		);
	}

	async function saveProjectMessage(
		input: {
			id?: string;
			projectId: string;
			body: string;
			parentId: string;
			mentionIds: string[];
			references: RecordReference[];
			responseRecipientIds: string[];
		},
		expectedRevision = 0,
		options?: CallOptions,
	) {
		return client.saveProjectMessage(
			create(SaveProjectMessageRequestSchema, {
				message: create(ProjectMessageSchema, input),
				expectedRevision,
			}),
			options,
		);
	}

	async function createTaskFromMessage(
		messageId: string,
		expectedRevision: number,
		task: Task,
		options?: CallOptions,
	) {
		return client.createTaskFromMessage(
			create(CreateTaskFromMessageRequestSchema, {
				messageId,
				expectedRevision,
				task: create(TaskSchema, task),
			}),
			options,
		);
	}

	async function deleteProjectMessage(
		messageId: string,
		expectedRevision: number,
		options?: CallOptions,
	) {
		return client.deleteProjectMessage(
			create(DeleteProjectMessageRequestSchema, {
				messageId,
				expectedRevision,
			}),
			options,
		);
	}

	async function getTask(id: string, options?: CallOptions) {
		const response = await client.getTask(
			create(GetTaskRequestSchema, { id }),
			options,
		);
		if (!response.task)
			throw new Error("The task response is missing its task.");
		return response.task;
	}
	return {
		saveProject,
		saveBoard,
		saveTask,
		listTaskDiscussion,
		saveTaskComment,
		deleteTaskComment,
		listProjectDiscussion,
		saveProjectMessage,
		createTaskFromMessage,
		deleteProjectMessage,
		getTask,
	};
}
