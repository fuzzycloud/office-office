import { expect, test } from "@playwright/test";
import { customerSearch } from "../src/customers/search";
import { fileSearch } from "../src/files/search";
import { reportSearch } from "../src/reports/search";
import { teamSearch } from "../src/team/search";

test("customer URLs keep supported states and bound record selectors without defaults", () => {
	expect(JSON.stringify(customerSearch({}))).toBe("{}");
	expect(
		customerSearch({
			q: "Sample",
			status: "lead",
			owner: "unassigned",
			create: "customer",
			sourceKind: "customer",
			sourceId: "sample-id",
		}),
	).toMatchObject({
		q: "Sample",
		status: "lead",
		owner: "unassigned",
		create: "customer",
		sourceKind: "customer",
		sourceId: "sample-id",
	});
	const invalid = customerSearch({
		q: "x".repeat(500),
		owner: 42,
		status: "pending",
		create: "member",
		edit: "profile",
	});
	expect(invalid.q).toHaveLength(200);
	expect(invalid.owner).toBeUndefined();
	expect(invalid.status).toBeUndefined();
	expect(invalid.create).toBeUndefined();
	expect(invalid.edit).toBeUndefined();
});

test("team URLs reject unrelated controls and preserve bounded identity and role filters", () => {
	expect(JSON.stringify(teamSearch({}))).toBe("{}");
	expect(
		teamSearch({
			q: "Sample",
			kind: "agent",
			role: "viewer",
			status: "pending",
			edit: "profile",
			sourceKind: "member",
			sourceId: "sample-member",
		}),
	).toMatchObject({
		q: "Sample",
		kind: "agent",
		role: "viewer",
		status: "pending",
		edit: "profile",
		sourceKind: "member",
		sourceId: "sample-member",
	});
	const invalid = teamSearch({
		q: ["Sample"],
		kind: "bot",
		role: "owner",
		status: "lead",
		create: "customer",
		edit: "customer",
	});
	expect(invalid.q).toBeUndefined();
	expect(invalid.kind).toBeUndefined();
	expect(invalid.role).toBeUndefined();
	expect(invalid.status).toBeUndefined();
	expect(invalid.create).toBeUndefined();
	expect(invalid.edit).toBeUndefined();
	expect(teamSearch({ q: "x".repeat(500) }).q).toHaveLength(200);
});

test("report routes preserve list context and exact revision links without serializing drafts or credentials", () => {
	expect(JSON.stringify(reportSearch({}))).toBe("{}");
	const parsed = reportSearch({
		q: "Sample evidence",
		status: "published",
		projectId: "project-1",
		groupBy: "topic",
		offset: "20",
		sourceKind: "report",
		sourceId: "report-1",
		revision: "3",
		edit: "report",
		body: "Unsaved private findings",
		draft: { title: "Private draft" },
		password: "do-not-copy",
		token: "do-not-copy",
		avatarUrl: "do-not-copy",
	});
	expect(JSON.parse(JSON.stringify(parsed))).toEqual({
		q: "Sample evidence",
		status: "published",
		projectId: "project-1",
		groupBy: "topic",
		offset: 20,
		sourceKind: "report",
		sourceId: "report-1",
		revision: 3,
		edit: "report",
	});
	expect(reportSearch({ create: "edition", groupBy: "period" })).toMatchObject({
		create: "edition",
		groupBy: "period",
	});
	expect(reportSearch({ create: "report", status: "draft" })).toMatchObject({
		create: "report",
		status: "draft",
	});
	const unrelated = reportSearch({
		status: "active",
		groupBy: "author",
		create: "file",
		edit: "member",
		upload: "file",
		view: "gallery",
		q: ["not a search string"],
	});
	expect(JSON.stringify(unrelated)).toBe("{}");
});

test("report search respects the RPC byte limit without cutting a Unicode code point", () => {
	const atLimit = reportSearch({ q: `${"x".repeat(196)}😀extra` }).q;
	expect(atLimit).toBe(`${"x".repeat(196)}😀`);
	expect(new TextEncoder().encode(atLimit).length).toBe(200);
	const wouldSplit = reportSearch({ q: `${"x".repeat(197)}😀extra` }).q;
	expect(wouldSplit).toBe("x".repeat(197));
	expect(wouldSplit).not.toContain("�");
	expect(reportSearch({ projectId: "p".repeat(500) }).projectId).toHaveLength(
		200,
	);
});

test("report page offsets accept the u32 boundary and reject invalid or default pages", () => {
	expect(reportSearch({ offset: "4294967295" }).offset).toBe(4294967295);
	for (const offset of [
		-1,
		"-1",
		1.5,
		"1.5",
		4294967296,
		"4294967296",
		Number.POSITIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		Number.NaN,
		"Infinity",
		"not-a-page",
		0,
		"0",
	]) {
		expect(
			reportSearch({ offset }).offset,
			`offset ${String(offset)} must not become a page`,
		).toBeUndefined();
	}
});

test("file routes retain gallery filters and exact selection while dropping unrelated editors and secrets", () => {
	expect(JSON.stringify(fileSearch({}))).toBe("{}");
	const parsed = fileSearch({
		view: "gallery",
		q: "Sample launch",
		category: "projects",
		projectId: "project-1",
		sourceKind: "file",
		sourceId: "file-1",
		revision: "2",
		upload: "file",
		body: "private attachment text",
		draft: { filename: "Private upload" },
		credentials: { password: "do-not-copy" },
		token: "do-not-copy",
		create: "report",
		edit: "report",
		offset: 20,
		groupBy: "topic",
	});
	expect(JSON.parse(JSON.stringify(parsed))).toEqual({
		view: "gallery",
		q: "Sample launch",
		category: "projects",
		projectId: "project-1",
		sourceKind: "file",
		sourceId: "file-1",
		revision: 2,
		upload: "file",
	});
	expect(fileSearch({ category: "reports" }).category).toBe("reports");
	expect(fileSearch({ category: "profile" }).category).toBe("profile");
});

test("file routes bound text and project selectors without turning invalid flags into actions", () => {
	const bounded = fileSearch({
		q: "q".repeat(500),
		projectId: "p".repeat(500),
	});
	expect(bounded.q).toHaveLength(200);
	expect(bounded.projectId).toHaveLength(200);
	expect(
		JSON.stringify(
			fileSearch({
				view: "files",
				category: "customers",
				upload: "profile",
				projectId: 123,
				q: ["private query"],
				create: "file",
				edit: "file",
			}),
		),
	).toBe("{}");
});
