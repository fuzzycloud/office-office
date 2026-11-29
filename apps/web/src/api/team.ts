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
		return client.saveMember(
			create(SaveMemberRequestSchema, {
				member: create(MemberSchema, record),
				password,
			}),
			options,
		);
	}

	async function saveProfile(
		bio: string,
		avatarUrl: string,
		avatarFileId = "",
		options?: CallOptions,
	) {
		return client.saveProfile(
			create(SaveProfileRequestSchema, { bio, avatarUrl, avatarFileId }),
			options,
		);
	}

	async function listRoles(options?: CallOptions) {
		return client.listRoles(create(ListRolesRequestSchema), options);
	}

	async function listAgentKeys(options?: CallOptions) {
		return client.listAgentKeys(create(ListAgentKeysRequestSchema), options);
	}

	async function revokeAgentKey(id: string, options?: CallOptions) {
		return client.revokeAgentKey(
			create(RevokeAgentKeyRequestSchema, { id }),
			options,
		);
	}

	async function rotateAgentKey(memberId: string, options?: CallOptions) {
		return client.rotateAgentKey(
			create(RotateAgentKeyRequestSchema, { memberId }),
			options,
		);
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
