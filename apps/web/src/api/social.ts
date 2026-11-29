import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	type OfficeService,
	SavePostRequestSchema,
	ScheduledPostSchema,
} from "../gen/office/v1/office_pb";
import type { ScheduledPost } from "./types";

export function createSocialApi(client: Client<typeof OfficeService>) {
	async function savePost(post: ScheduledPost, options?: CallOptions) {
		return client.savePost(
			create(SavePostRequestSchema, {
				post: create(ScheduledPostSchema, post),
			}),
			options,
		);
	}
	return { savePost };
}
