import { create } from "@bufbuild/protobuf";
import type { CallOptions, Client } from "@connectrpc/connect";
import {
	CreateNotificationRequestSchema,
	GetNotificationRequestSchema,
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
		const response = await client.createNotification(
			create(CreateNotificationRequestSchema, input),
			options,
		);
		if (!response.notifications.length)
			throw new Error(
				"The notification response is missing its saved notifications.",
			);
		return response;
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
		const response = await client.updateNotification(
			create(UpdateNotificationRequestSchema, input),
			options,
		);
		if (!response.notification)
			throw new Error(
				"The notification response is missing its saved notification.",
			);
		if (response.notification.id !== input.id)
			throw new Error(
				"The notification response returned a different notification.",
			);
		return { ...response, notification: response.notification };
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
	async function getNotification(id: string, options?: CallOptions) {
		const response = await client.getNotification(
			create(GetNotificationRequestSchema, { id }),
			options,
		);
		if (!response.notification)
			throw new Error("The notification response is missing its notification.");
		if (response.notification.id !== id)
			throw new Error(
				"The notification response returned a different notification.",
			);
		return response.notification;
	}

	return {
		getNotification,
		createNotification,
		listNotifications,
		updateNotification,
		listActivity,
		resolveSource,
	};
}
