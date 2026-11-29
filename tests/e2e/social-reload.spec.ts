import { expect, test } from "./fixtures";

test("reloading one post cannot seed another post editor reached through browser history", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspaceResponse = await office.rpc("GetWorkspace", {}, token);
	expect(workspaceResponse.ok()).toBeTruthy();
	const workspace = await workspaceResponse.json();
	const connection = workspace.connections[0];
	expect(
		connection,
		"explicit sample bootstrap creates a real disconnected channel",
	).toBeTruthy();
	const posts = [];
	for (const content of ["Sample reload source A", "Sample history target B"]) {
		const response = await office.rpc(
			"SavePost",
			{ post: { connectionId: connection.id, content, status: "draft" } },
			token,
		);
		expect(response.ok()).toBeTruthy();
		posts.push((await response.json()).post);
	}
	const [a, b] = posts;
	const editUrl = (id: string) =>
		`/social?sourceKind=post&sourceId=${id}&edit=post`;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(editUrl(b.id));
	const editor = page.getByRole("dialog", { name: "Edit post", exact: true });
	const content = editor.getByLabel("Post content", { exact: true });
	await expect(content).toHaveValue(b.content);
	// Seed an address-history entry using the browser's native API. Back/Forward
	// then exercise the real router popstate path without invoking an app open handler
	// (or reloading the document, which would hide stale mounted-controller state).
	await page.evaluate(
		(url) => window.history.pushState(null, "", url),
		editUrl(a.id),
	);
	await page.goBack();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get("sourceId") === b.id &&
			url.searchParams.get("edit") === "post",
	);
	await expect(content).toHaveValue(b.content);
	await page.goForward();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get("sourceId") === a.id &&
			url.searchParams.get("edit") === "post",
	);
	await expect(content).toHaveValue(a.content);

	let rejectedSaves = 0;
	await page.route(
		"**/office.v1.OfficeService/SavePost",
		async (route) => {
			const request = route.request();
			expect(request.headers().authorization).toBe(`Bearer ${token}`);
			expect(request.postDataJSON()).toMatchObject({
				post: { id: a.id, content: "Sample discarded dirty A draft" },
				expectedRevision: a.revision,
			});
			rejectedSaves++;
			// The simulated conflict occurs before any write reaches the real server.
			await route.fulfill({
				status: 409,
				contentType: "application/json",
				body: JSON.stringify({
					code: "aborted",
					message: "Sample post revision conflict; reload before saving",
				}),
			});
		},
		{ times: 1 },
	);
	await content.fill("Sample discarded dirty A draft");
	await editor
		.getByRole("button", { name: "Save changes", exact: true })
		.click();
	await expect(editor.getByRole("alert")).toContainText(/conflict|changed/i);
	await editor
		.getByRole("button", { name: "Reload post and discard draft", exact: true })
		.click();
	await expect(content).toHaveValue(a.content);
	await editor.getByRole("button", { name: /^Close(?: dialog)?$/ }).click();
	await expect(editor).toHaveCount(0);
	await expect(
		page.getByRole("dialog", { name: "Unsaved post changes", exact: true }),
	).toHaveCount(0);
	await page.goBack();
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get("sourceId") === b.id &&
			url.searchParams.get("edit") === "post",
	);
	await expect(editor).toBeVisible();
	await expect(content).toHaveValue(b.content);

	const updatedContent = "Sample history target B updated after A reload";
	let savedId = "";
	await page.route("**/office.v1.OfficeService/SavePost", async (route) => {
		const body = route.request().postDataJSON();
		expect(body).toMatchObject({
			post: { id: b.id, content: updatedContent },
			expectedRevision: b.revision,
		});
		savedId = body.post.id;
		await route.continue();
	});
	await content.fill(updatedContent);
	await editor
		.getByRole("button", { name: "Save changes", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	expect(rejectedSaves).toBe(1);
	expect(savedId).toBe(b.id);
	const afterResponse = await office.rpc("GetWorkspace", {}, token);
	expect(afterResponse.ok()).toBeTruthy();
	const after = await afterResponse.json();
	expect(after.posts.find((item: { id: string }) => item.id === a.id)).toEqual(
		a,
	);
	expect(
		after.posts.find((item: { id: string }) => item.id === b.id),
	).toMatchObject({
		id: b.id,
		content: updatedContent,
		revision: b.revision + 1,
	});
});
