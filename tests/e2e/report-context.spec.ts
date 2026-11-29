import { expect, type Office, test } from "./fixtures";

async function aiMember(office: Office, admin: string, name: string) {
	const saved = await office.rpc(
		"SaveMember",
		{ member: { name, kind: "agent", role: "member", status: "active" } },
		admin,
	);
	expect(saved.ok()).toBeTruthy();
	const receipt = await saved.json();
	const exchanged = await office.rpc("ExchangeAgentKey", {
		key: receipt.secret,
	});
	expect(exchanged.ok()).toBeTruthy();
	return {
		member: receipt.member,
		token: (await exchanged.json()).token as string,
	};
}

test("review context uses stable exact-editor identities and never writes workspace activity", async ({
	office,
}) => {
	const { token, user } = await office.bootstrap(false);
	const editor = await aiMember(
		office,
		token,
		"Sample duplicate reviewer name",
	);
	const candidate = await aiMember(
		office,
		token,
		"Sample duplicate reviewer name",
	);
	const created = await office.rpc(
		"SaveReport",
		{
			report: {
				title: "Sample review eligibility",
				body: "Sample first revision",
				kind: "research",
				status: "draft",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const first = (await created.json()).report;
	const updated = await office.rpc(
		"SaveReport",
		{
			report: { ...first, body: "Sample editor revision" },
			expectedRevision: first.revision,
		},
		editor.token,
	);
	expect(updated.ok()).toBeTruthy();
	const second = (await updated.json()).report;
	expect(second.revision).toBe(2);
	expect(second.updatedBy).toBe(candidate.member.name);
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	const response = await office.rpc(
		"GetReportReviewContext",
		{ reportId: second.id },
		token,
	);
	expect(response.status()).toBe(200);
	const context = await response.json();
	expect(context).toMatchObject({
		reportId: second.id,
		reportRevision: 2,
		latestRevision: 2,
		canRequestReview: true,
	});
	expect(context.eligibleReviewerIds).toEqual([candidate.member.id]);
	expect(context.eligibleReviewerIds).not.toContain(editor.member.id);
	expect(context.eligibleReviewerIds).not.toContain(user.id);
	const historical = await (
		await office.rpc(
			"GetReportReviewContext",
			{ reportId: second.id, reportRevision: 1 },
			token,
		)
	).json();
	expect(historical.reportRevision).toBe(1);
	expect(historical.latestRevision).toBe(2);
	expect(historical.canRequestReview ?? false).toBe(false);
	expect(historical.eligibleReviewerIds ?? []).toEqual([]);
	expect(historical.unavailableReason).toBeTruthy();
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(after).toEqual(before);
	for (const [request, expected] of [
		[{ reportId: "missing" }, 404],
		[{ reportId: second.id, reportRevision: 999 }, 404],
	] as const) {
		expect(
			(await office.rpc("GetReportReviewContext", request, token)).status(),
		).toBe(expected);
	}
	expect(
		(
			await office.rpc("GetReportReviewContext", { reportId: second.id })
		).status(),
	).toBe(401);
	const demoted = await office.rpc(
		"SaveMember",
		{ member: { ...editor.member, role: "viewer" } },
		token,
	);
	expect(demoted.ok()).toBeTruthy();
	const readOnly = await office.rpc(
		"GetReportReviewContext",
		{ reportId: second.id },
		editor.token,
	);
	expect(readOnly.ok()).toBeTruthy();
	const readOnlyContext = await readOnly.json();
	expect(readOnlyContext.latestRevision).toBe(2);
	expect(readOnlyContext.canRequestReview ?? false).toBe(false);
	expect(readOnlyContext.eligibleReviewerIds ?? []).toEqual([]);
});

test("report grouping orders metadata across pages without transferring full bodies", async ({
	office,
}) => {
	const { token } = await office.bootstrap(false);
	for (let index = 0; index < 24; index++) {
		const response = await office.rpc(
			"SaveReport",
			{
				report: {
					title: `Sample grouped report ${index}`,
					body: "Sample body excluded from metadata lists. ".repeat(40),
					kind: "research",
					status: "published",
					topic: index % 3 === 0 ? "" : index % 3 === 1 ? "Zeta" : "Alpha",
					period: index % 2 ? "2026-W02" : "2026-W01",
				},
			},
			token,
		);
		expect(response.ok()).toBeTruthy();
	}
	for (const groupBy of ["topic", "period"] as const) {
		const groups: string[] = [];
		const ids = new Set<string>();
		let offset = 0;
		do {
			const response = await office.rpc(
				"ListReports",
				{ query: "Sample grouped report", groupBy, pageSize: 5, offset },
				token,
			);
			expect(response.ok()).toBeTruthy();
			const page = await response.json();
			expect(page.totalCount).toBe(24);
			for (const report of page.reports) {
				expect(report.body ?? "").toBe("");
				expect(ids.has(report.id)).toBe(false);
				ids.add(report.id);
				groups.push(report[groupBy] ?? "");
			}
			offset = page.nextOffset ?? 0;
		} while (offset);
		expect(ids.size).toBe(24);
		const ordered = [...groups].sort((left, right) =>
			left === ""
				? right === ""
					? 0
					: 1
				: right === ""
					? -1
					: left.localeCompare(right),
		);
		expect(groups).toEqual(ordered);
	}
	expect(
		(
			await office.rpc("ListReports", { groupBy: "unsupported" }, token)
		).status(),
	).toBe(400);
});
