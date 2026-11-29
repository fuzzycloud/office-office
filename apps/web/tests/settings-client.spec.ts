import { create } from "@bufbuild/protobuf";
import { createRouterTransport } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { createOfficeClient } from "../src/api/client";
import {
	type AgentKey,
	OfficeService,
	type WorkspaceSettings,
	WorkspaceSettingsSchema,
} from "../src/gen/office/v1/office_pb";

test("settings receipts confirm all three exact submitted values", async () => {
	const settings = create(WorkspaceSettingsSchema, {
		workspaceName: "Sample shared settings",
		defaultTheme: "dark",
		timezone: "Asia/Kathmandu",
	});
	let receipt: WorkspaceSettings | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				saveSettings: (request) => {
					expect(request.settings).toMatchObject(settings);
					return { settings: receipt };
				},
			}),
		),
	);
	for (const invalid of [
		undefined,
		{ ...settings, workspaceName: "Different office" },
		{ ...settings, defaultTheme: "light" },
		{ ...settings, timezone: "UTC" },
	]) {
		receipt = invalid;
		await expect.soft(api.saveSettings(settings)).rejects.toThrow();
	}
	receipt = settings;
	expect((await api.saveSettings(settings)).settings).toMatchObject(settings);
});

test("key rotation confirms the target AI member, an active key and an opaque nonblank one-time secret", async () => {
	const valid = { id: "new-key", memberId: "ai-member", revoked: false };
	let key: Partial<AgentKey> | undefined = valid;
	let secret = `oo_${"a".repeat(64)}`;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				rotateAgentKey: (request) => {
					expect(request.memberId).toBe("ai-member");
					return { key, secret };
				},
			}),
		),
	);
	for (const invalid of [
		undefined,
		{ ...valid, id: "" },
		{ ...valid, memberId: "another-member" },
		{ ...valid, revoked: true },
	]) {
		key = invalid;
		await expect.soft(api.rotateAgentKey("ai-member")).rejects.toThrow();
	}
	key = valid;
	for (const invalid of ["", "   "]) {
		secret = invalid;
		await expect.soft(api.rotateAgentKey("ai-member")).rejects.toThrow();
	}
	secret = "opaque-next-format-key";
	const saved = await api.rotateAgentKey("ai-member");
	expect(saved.key).toMatchObject(valid);
	expect(saved.secret).toBe(secret);
});

test("key revocation confirms the requested key and revoked state, including repeated revocation", async () => {
	let key: Partial<AgentKey> | undefined;
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, {
				revokeAgentKey: (request) => {
					expect(request.id).toBe("selected-key");
					return { key };
				},
			}),
		),
	);
	for (const invalid of [
		undefined,
		{ id: "another-key", revoked: true },
		{ id: "selected-key", revoked: false },
	]) {
		key = invalid;
		await expect.soft(api.revokeAgentKey("selected-key")).rejects.toThrow();
	}
	key = { id: "selected-key", revoked: true };
	expect((await api.revokeAgentKey("selected-key")).key).toMatchObject(key);
	expect((await api.revokeAgentKey("selected-key")).key).toMatchObject(key);
});

test("settings and key calls retain cancellation options and an empty key list remains valid", async () => {
	const api = createOfficeClient(
		createRouterTransport((router) =>
			router.service(OfficeService, { listAgentKeys: () => ({ keys: [] }) }),
		),
	);
	expect((await api.listAgentKeys()).keys).toEqual([]);
	const controller = new AbortController();
	controller.abort();
	const options = { signal: controller.signal };
	await expect(
		api.saveSettings(create(WorkspaceSettingsSchema), options),
	).rejects.toThrow();
	await expect(api.rotateAgentKey("ai-member", options)).rejects.toThrow();
	await expect(api.revokeAgentKey("selected-key", options)).rejects.toThrow();
});
