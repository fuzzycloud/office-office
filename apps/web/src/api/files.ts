import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	DeleteFileRequestSchema,
	ListFilesRequestSchema,
	type OfficeService,
} from "../gen/office/v1/office_pb";

export function createFilesApi(client: Client<typeof OfficeService>) {
	async function listFiles(
		module: string,
		recordId = "",
		options?: CallOptions,
	) {
		return client.listFiles(
			create(ListFilesRequestSchema, { module, recordId }),
			options,
		);
	}

	async function deleteFile(
		id: string,
		expectedRevision: number,
		options?: CallOptions,
	) {
		return client.deleteFile(
			create(DeleteFileRequestSchema, { id, expectedRevision }),
			options,
		);
	}

	return { listFiles, deleteFile };
}
