import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	GetSetupStatusRequestSchema,
	GetWorkspaceRequestSchema,
	type OfficeService,
	SaveSettingsRequestSchema,
	WorkspaceSettingsSchema,
} from "../gen/office/v1/office_pb";
import type { SettingsInput, Workspace } from "./types";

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

	async function saveSettings(settings: SettingsInput, options?: CallOptions) {
		const response = await client.saveSettings(
			create(SaveSettingsRequestSchema, {
				settings: create(WorkspaceSettingsSchema, settings),
			}),
			options,
		);
		const saved = response.settings;
		if (
			!saved ||
			saved.workspaceName !== settings.workspaceName ||
			saved.defaultTheme !== settings.defaultTheme ||
			saved.timezone !== settings.timezone
		)
			throw new Error(
				"The save response does not confirm the submitted workspace settings.",
			);
		return { ...response, settings: saved };
	}
	return { getSetupStatus, getWorkspace, saveSettings };
}
