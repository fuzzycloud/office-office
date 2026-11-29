// Browser entry point. Non-browser callers import ./api/client instead.

export {
	bootstrapAdmin,
	login,
	logout,
	recoverBrowserSession,
	sessionChangedEvent,
	sessionExpiredMessage,
} from "./api/browser";
export {
	downloadFile,
	getFileBlob,
	getFilePreviewBlob,
	uploadFile,
} from "./api/browser-files";
export type { CallOptions, Transport } from "./api/client";
export { createOfficeClient } from "./api/client";
export type * from "./api/types";

import { browserOfficeClient } from "./api/browser";
export const {
	getSetupStatus,
	getWorkspace,
	saveSettings,
	saveMember,
	saveProfile,
	listRoles,
	listAgentKeys,
	revokeAgentKey,
	rotateAgentKey,
	getMember,
	saveCustomer,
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
	getProject,
	getBoard,
	listReports,
	getReport,
	getReportReviewContext,
	saveReport,
	listReportReviews,
	requestReportReview,
	decideReportReview,
	createNotification,
	listNotifications,
	getNotification,
	updateNotification,
	listActivity,
	resolveSource,
	listFiles,
	deleteFile,
	savePost,
} = browserOfficeClient;
