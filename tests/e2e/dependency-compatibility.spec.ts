import { gzipSync, zstdCompressSync } from "node:zlib";
import { expect, test } from "./fixtures";

for (const [encoding, compress] of [
	["gzip", gzipSync],
	["zstd", zstdCompressSync],
] as const) {
	test(`${encoding} RPC requests preserve live AI authorization and durable revocation`, async ({
		office,
		request,
	}) => {
		const { token: admin } = await office.bootstrap(false);
		const created = await office.rpc(
			"SaveMember",
			{
				member: {
					name: `Sample ${encoding} RPC reader`,
					kind: "agent",
					role: "viewer",
					status: "active",
				},
			},
			admin,
		);
		expect(created.ok()).toBe(true);
		const member = await created.json();
		const exchanged = await office.rpc("ExchangeAgentKey", {
			key: member.secret,
		});
		expect(exchanged.ok()).toBe(true);
		const { token } = await exchanged.json();
		const read = () =>
			request.post(`${office.url}/rpc/office.v1.OfficeService/GetWorkspace`, {
				data: compress(Buffer.from("{}")),
				headers: {
					"Content-Type": "application/json",
					"Content-Encoding": encoding,
					"Connect-Protocol-Version": "1",
					Authorization: `Bearer ${token}`,
				},
			});
		const allowed = await read();
		expect(allowed.status()).toBe(200);
		expect((await allowed.json()).currentUser.id).toBe(member.member.id);
		const rotated = await office.rpc(
			"RotateAgentKey",
			{ memberId: member.member.id },
			admin,
		);
		expect(rotated.ok()).toBe(true);
		for (const restarted of [false, true]) {
			if (restarted) await office.restart();
			const rejected = await read();
			expect(rejected.status()).toBe(401);
			expect((await rejected.json()).code).toBe("unauthenticated");
		}
	});
}
