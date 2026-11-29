import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	CreateNotificationRequestSchema,
	ListActivityRequestSchema,
	ListNotificationsRequestSchema,
	type OfficeService,
	ResolveSourceRequestSchema,
	UpdateNotificationRequestSchema,
} from "../gen/office/v1/office_pb";
import type { NotificationDraft } from "./types";

export function createActivityApi(client: Client<typeof OfficeService>) {
	async function createNotification(
		input: NotificationDraft,
		options?: CallOptions,
	) {
		return client.createNotification(
			create(CreateNotificationRequestSchema, input),
			options,
		);
	}

	async function listNotifications(
		input: {
			scope: string;
			status: string;
			pageSize: number;
			offset: number;
		},
		options?: CallOptions,
	) {
		return client.listNotifications(
			create(ListNotificationsRequestSchema, input),
			options,
		);
	}

	async function updateNotification(
		input: {
			id: string;
			expectedRevision: number;
			action: string;
			claimId: string;
			note: string;
		},
		options?: CallOptions,
	) {
		return client.updateNotification(
			create(UpdateNotificationRequestSchema, input),
			options,
		);
	}

	async function listActivity(
		offset = 0,
		pageSize = 20,
		options?: CallOptions,
	) {
		return client.listActivity(
			create(ListActivityRequestSchema, { offset, pageSize }),
			options,
		);
	}

	async function resolveSource(
		kind: string,
		id: string,
		revision = 0,
		options?: CallOptions,
	) {
		return client.resolveSource(
			create(ResolveSourceRequestSchema, { kind, id, revision }),
			options,
		);
	}
	return {
		createNotification,
		listNotifications,
		updateNotification,
		listActivity,
		resolveSource,
	};
}
