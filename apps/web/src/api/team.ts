import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	GetMemberRequestSchema,
	ListAgentKeysRequestSchema,
	ListRolesRequestSchema,
	MemberSchema,
	type OfficeService,
	RevokeAgentKeyRequestSchema,
	RotateAgentKeyRequestSchema,
	SaveMemberRequestSchema,
	SaveProfileRequestSchema,
} from "../gen/office/v1/office_pb";
import type { Member } from "./types";

export function createTeamApi(client: Client<typeof OfficeService>) {
	async function saveMember(member: Member, options?: CallOptions) {
		const { password = "", ...record } = member;
		const response = await client.saveMember(
			create(SaveMemberRequestSchema, {
				member: create(MemberSchema, record),
				password,
			}),
			options,
		);
		if (!response.member?.id)
			throw new Error("The member response is missing its saved member.");
		if (member.id && response.member.id !== member.id)
			throw new Error("The member response returned a different member.");
		return { ...response, member: response.member };
	}

	async function saveProfile(
		bio: string,
		avatarUrl: string,
		avatarFileId = "",
		options?: CallOptions,
	) {
		const response = await client.saveProfile(
			create(SaveProfileRequestSchema, { bio, avatarUrl, avatarFileId }),
			options,
		);
		if (!response.member?.id)
			throw new Error("The profile response is missing its saved member.");
		return { ...response, member: response.member };
	}

	async function listRoles(options?: CallOptions) {
		return client.listRoles(create(ListRolesRequestSchema), options);
	}

	async function listAgentKeys(options?: CallOptions) {
		return client.listAgentKeys(create(ListAgentKeysRequestSchema), options);
	}

	async function revokeAgentKey(id: string, options?: CallOptions) {
		const response = await client.revokeAgentKey(
			create(RevokeAgentKeyRequestSchema, { id }),
			options,
		);
		if (!response.key || response.key.id !== id || !response.key.revoked)
			throw new Error(
				"The revoke response does not confirm the selected key was revoked.",
			);
		return { ...response, key: response.key };
	}

	async function rotateAgentKey(memberId: string, options?: CallOptions) {
		const response = await client.rotateAgentKey(
			create(RotateAgentKeyRequestSchema, { memberId }),
			options,
		);
		if (
			!response.key?.id.trim() ||
			response.key.memberId !== memberId ||
			response.key.revoked ||
			!response.secret.trim()
		)
			throw new Error(
				"The rotation response does not confirm an active key and one-time secret for the selected member.",
			);
		return { ...response, key: response.key };
	}

	async function getMember(id: string, options?: CallOptions) {
		const response = await client.getMember(
			create(GetMemberRequestSchema, { id }),
			options,
		);
		if (!response.member)
			throw new Error("The member response is missing its member.");
		return response.member;
	}
	return {
		saveMember,
		saveProfile,
		listRoles,
		listAgentKeys,
		revokeAgentKey,
		rotateAgentKey,
		getMember,
	};
}
