import type {
	AgentKey,
	Board as GeneratedBoard,
	Customer as GeneratedCustomer,
	Member as GeneratedMember,
	Project as GeneratedProject,
	RecordReference as GeneratedRecordReference,
	ScheduledPost as GeneratedScheduledPost,
	Task as GeneratedTask,
	GetWorkspaceResponse,
	Notification,
	Report,
	ReportReview,
	WorkspaceSettings,
} from "../gen/office/v1/office_pb";

export type { AgentKey, Notification, Report, ReportReview };
export type Member = Omit<GeneratedMember, "$typeName" | "avatarFileId"> & {
	avatarFileId?: string;
	password?: string;
};
export type Customer = Omit<GeneratedCustomer, "$typeName">;
export type Project = Omit<GeneratedProject, "$typeName">;
export type Board = Omit<GeneratedBoard, "$typeName">;
export type ScheduledPost = Omit<GeneratedScheduledPost, "$typeName">;
/** Older callers can omit the guard; new editors retain their observed revision. */
export type PostInput = Omit<ScheduledPost, "revision"> & { revision?: number };
export type SettingsInput = Omit<WorkspaceSettings, "$typeName">;
export type Task = Omit<
	GeneratedTask,
	"$typeName" | "commentCount" | "sourceMessageId" | "sourceMessageRevision"
> &
	Partial<
		Pick<
			GeneratedTask,
			"commentCount" | "sourceMessageId" | "sourceMessageRevision"
		>
	>;
export type RecordReference = Omit<GeneratedRecordReference, "$typeName">;
export type Workspace = GetWorkspaceResponse & {
	settings: WorkspaceSettings;
	currentUser: NonNullable<GetWorkspaceResponse["currentUser"]>;
};
export type NotificationDraft = {
	requestId: string;
	title: string;
	body: string;
	kind: string;
	recipientIds: string[];
	sourceKind: string;
	sourceId: string;
};

export type { GitHubConnection, GitHubInstallation, GitHubRepository, GitHubAuditEntry } from "../gen/office/v1/office_pb";
export type { GitHubConnectInput, GitHubPublishersInput } from "./github";
