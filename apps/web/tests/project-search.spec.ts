import { expect, test } from "@playwright/test";
import { projectSearch } from "../src/projects/search";

test("project search retains bounded workflow context and discards invalid selectors", () => {
	expect(
		projectSearch({
			projectId: "p",
			boardId: "b",
			view: "board",
			q: "launch",
			owner: "m",
			priority: "urgent",
			status: "active",
			sourceKind: "task",
			sourceId: "t",
			create: "project",
		}),
	).toEqual({
		projectId: "p",
		boardId: "b",
		view: "board",
		q: "launch",
		owner: "m",
		priority: "urgent",
		status: "active",
		sourceKind: "task",
		sourceId: "t",
		revision: undefined,
		create: "project",
	});
	const invalid = projectSearch({
		projectId: 42,
		boardId: ["b"],
		view: "other",
		q: "x".repeat(600),
		owner: {},
		priority: "bad",
		status: "bad",
		create: "task",
		revision: -1,
	});
	expect(invalid.projectId).toBeUndefined();
	expect(invalid.boardId).toBeUndefined();
	expect(invalid.view).toBeUndefined();
	expect(invalid.q).toHaveLength(300);
	expect(invalid.owner).toBeUndefined();
	expect(invalid.priority).toBeUndefined();
	expect(invalid.status).toBeUndefined();
	expect(invalid.create).toBeUndefined();
	expect(invalid.revision).toBeUndefined();
});
