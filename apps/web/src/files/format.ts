import type { FileRecord } from "../gen/office/v1/office_pb";

export const fileSize = (bytes: bigint) =>
	Number(bytes) < 1024
		? `${bytes} B`
		: Number(bytes) < 1024 * 1024
			? `${(Number(bytes) / 1024).toFixed(1)} KB`
			: `${(Number(bytes) / 1024 / 1024).toFixed(1)} MB`;
export const categoryName = (module: string) =>
	module === "projects"
		? "Project files"
		: module === "reports"
			? "Report files"
			: module === "profile"
				? "Profile pictures"
				: module;
export const isImage = (file: FileRecord) =>
	!file.deleted &&
	["image/png", "image/jpeg", "image/webp"].includes(file.contentType);
export const errorMessage = (cause: unknown) =>
	cause instanceof Error
		? cause.message
		: "The file request failed. Please try again.";
