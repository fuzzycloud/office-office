import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	type OfficeService,
	SavePostRequestSchema,
	ScheduledPostSchema,
} from "../gen/office/v1/office_pb";
import type { PostInput } from "./types";

export function createSocialApi(client: Client<typeof OfficeService>) {
	async function savePost(post: PostInput, options?: CallOptions) {
		// Capture presence before schema defaults: an omitted legacy guard is not zero.
		const expectedRevision = post.revision;
		const submitted = create(ScheduledPostSchema, post);
		const response = await client.savePost(
			create(SavePostRequestSchema, {
				post: submitted,
				expectedRevision,
			}),
			options,
		);
		const saved = response.post;
		if (
			!saved?.id ||
			!saved.revision ||
			(submitted.id && submitted.id !== saved.id) ||
			(expectedRevision !== undefined &&
				saved.revision !== expectedRevision + 1) ||
			saved.connectionId !== submitted.connectionId ||
			saved.content !== submitted.content ||
			saved.status !== submitted.status ||
			saved.scheduledAt !== submitted.scheduledAt
		)
			throw new Error("The save response does not confirm the submitted post.");
		return { ...response, post: saved };
	}
	return { savePost };
}
