import { createClient, type Transport } from "@connectrpc/connect";
import { OfficeService } from "../gen/office/v1/office_pb";

export type { CallOptions, Transport } from "@connectrpc/connect";
export type * from "./types";

import { createActivityApi } from "./activity";
import { createCustomersApi } from "./customers";
import { createFilesApi } from "./files";
import { createGitHubApi } from "./github";
import { createProjectsApi } from "./projects";
import { createReportsApi } from "./reports";
import { createSocialApi } from "./social";
import { createTeamApi } from "./team";
import { createWorkspaceApi } from "./workspace";

/** Typed domain operations, using only the caller-provided transport. */
export function createOfficeClient(transport: Transport) {
	const client = createClient(OfficeService, transport);
	return {
		...createWorkspaceApi(client),
		...createTeamApi(client),
		...createProjectsApi(client),
		...createReportsApi(client),
		...createActivityApi(client),
		...createFilesApi(client),
		...createGitHubApi(client),
		...createCustomersApi(client),
		...createSocialApi(client),
	};
}
