import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import type { WorkspaceSettings } from "../gen/office/v1/office_pb";
import {
	GetSetupStatusRequestSchema,
	GetWorkspaceRequestSchema,
	type OfficeService,
	SaveSettingsRequestSchema,
	WorkspaceSettingsSchema,
} from "../gen/office/v1/office_pb";
import type { Workspace } from "./types";

export function createWorkspaceApi(client: Client<typeof OfficeService>) {
	async function getSetupStatus(options?: CallOptions) {
		return client.getSetupStatus(create(GetSetupStatusRequestSchema), options);
	}

	async function getWorkspace(options?: CallOptions): Promise<Workspace> {
		const response = await client.getWorkspace(
			create(GetWorkspaceRequestSchema),
			options,
		);
		if (!response.settings || !response.currentUser)
			throw new Error(
				"The workspace response is missing its settings or signed-in user.",
			);
		return {
			...response,
			settings: response.settings,
			currentUser: response.currentUser,
		};
	}

	async function saveSettings(
		settings: WorkspaceSettings,
		options?: CallOptions,
	) {
		return client.saveSettings(
			create(SaveSettingsRequestSchema, {
				settings: create(WorkspaceSettingsSchema, settings),
			}),
			options,
		);
	}
	return { getSetupStatus, getWorkspace, saveSettings };
}
