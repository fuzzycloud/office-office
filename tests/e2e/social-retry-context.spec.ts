import { expect, test } from "./fixtures";

test("discarding newer edits after an original-save retry immediately shows the committed post in the queue", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspaceResponse = await office.rpc("GetWorkspace", {}, token);
	expect(workspaceResponse.ok()).toBeTruthy();
	const initialWorkspace = await workspaceResponse.json();
	const channel = initialWorkspace.connections.find(
		(item: { demo?: boolean }) => item.demo,
	);
	expect(
		channel,
		"the channel is an explicit sample from real RPC bootstrap",
	).toBeTruthy();
	const original =
		"Sample original committed queue body retained after discarding newer edits.";
	const newer =
		"Sample unsaved newer body that must never replace the confirmed queue record.";
	const attempts: unknown[] = [];
	let saved: { id: string; content: string; revision: number } | undefined;
	await page.route("**/office.v1.OfficeService/SavePost", async (route) => {
		expect(route.request().headers().authorization).toBe(`Bearer ${token}`);
		attempts.push(route.request().postDataJSON());
		const response = await route.fetch();
		expect(response.ok(), "the real server commits the post save").toBeTruthy();
		const receipt = (await response.json()).post;
		if (attempts.length === 1) {
			saved = receipt;
			await route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample original queue receipt delivery failed",
				},
			});
		} else {
			expect(receipt).toEqual(saved);
			await route.fulfill({ response });
		}
	});
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/social");
	await page.getByRole("button", { name: "Compose post", exact: true }).click();
	const editor = page
		.getByRole("dialog")
		.filter({ has: page.getByLabel("Post content", { exact: true }) });
	await editor.getByLabel("Channel", { exact: true }).selectOption(channel.id);
	await editor.getByLabel("Post content", { exact: true }).fill(original);
	await editor.getByLabel("Status", { exact: true }).selectOption("draft");
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor.getByRole("alert")).toContainText(
		"Sample original queue receipt delivery failed",
	);
	await editor.getByLabel("Post content", { exact: true }).fill(newer);
	const confirmed = page.waitForResponse(
		(response) => response.url().endsWith("/SavePost") && response.ok(),
	);
	await editor
		.getByRole("button", { name: "Retry original save", exact: true })
		.click();
	const receipt = (await (await confirmed).json()).post;
	expect(receipt).toMatchObject({
		id: saved?.id,
		content: original,
		revision: 1,
	});
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		newer,
	);
	await expect(
		editor.getByRole("button", { name: "Save changes", exact: true }),
	).toBeEnabled();
	expect(attempts).toHaveLength(2);
	expect(attempts[1]).toEqual(attempts[0]);
	await editor.getByRole("button", { name: "Close", exact: true }).click();
	const discard = page.getByRole("dialog", {
		name: "Unsaved post changes",
		exact: true,
	});
	await expect(discard).toBeVisible();
	await discard
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	await expect(editor).toHaveCount(0);
	// No reload, route re-entry or manual refresh: a confirmed save must update the
	// current queue even when the editor deliberately keeps newer local fields.
	await expect(
		page.getByRole("article", { name: `Post: ${original}`, exact: true }),
	).toBeVisible();
	await expect(page.getByText(newer, { exact: true })).toHaveCount(0);
	expect(attempts).toHaveLength(2);
	const afterResponse = await office.rpc("GetWorkspace", {}, token);
	expect(afterResponse.ok()).toBeTruthy();
	const after = await afterResponse.json();
	expect(after.posts).toHaveLength(initialWorkspace.posts.length + 1);
	expect(
		after.posts.filter((post: { id: string }) => post.id === saved?.id),
	).toEqual([expect.objectContaining({ content: original, revision: 1 })]);
	expect(
		after.posts.filter(
			(post: { content: string }) =>
				post.content === original || post.content === newer,
		),
	).toHaveLength(1);
});
