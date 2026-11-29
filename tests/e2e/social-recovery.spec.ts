import { expect, test } from "./fixtures";

test("a failed workspace refresh preserves the open post draft and disables saving until recovery", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/social");
	await page.getByRole("button", { name: "Compose post", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Add post", exact: true });
	const content = "Sample unsent content survives a failed permission refresh.";
	await editor.getByLabel("Post content", { exact: true }).fill(content);
	let failing = true;
	await page.route("**/office.v1.OfficeService/GetWorkspace", async (route) => {
		if (failing)
			await route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({
					code: "unavailable",
					message: "workspace refresh unavailable",
				}),
			});
		else await route.continue();
	});
	await page.context().setOffline(true);
	const failed = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetWorkspace") && response.status() === 503,
	);
	await page.context().setOffline(false);
	await failed;
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		content,
	);
	await expect(
		editor.getByLabel("Post content", { exact: true }),
	).toBeDisabled();
	await expect(
		editor.getByRole("button", { name: "Add post", exact: true }),
	).toBeDisabled();
	failing = false;
	const recovered = page.waitForResponse(
		(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
	);
	await editor
		.getByRole("button", { name: "Refresh workspace", exact: true })
		.click();
	await recovered;
	await expect(editor.getByLabel("Post content", { exact: true })).toHaveValue(
		content,
	);
	await expect(
		editor.getByLabel("Post content", { exact: true }),
	).toBeEnabled();
	const response = await office.rpc("GetWorkspace", {}, token);
	expect(response.ok()).toBeTruthy();
	const workspace = await response.json();
	expect(
		workspace.posts.some(
			(post: { content: string }) => post.content === content,
		),
	).toBe(false);
});
