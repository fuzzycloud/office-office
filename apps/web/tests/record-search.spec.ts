import { expect, test } from "@playwright/test";
import { customerSearch } from "../src/customers/search";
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
