import { expect, test } from "./fixtures";

test("Back and role navigation preserve an unsaved settings draft until explicit discard", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/");
	await page.getByRole("link", { name: "Settings", exact: true }).click();
	const name = page.getByLabel("Workspace name", { exact: true });
	await name.fill("Sample unsent settings draft");
	await page.goBack();
	const prompt = page.getByRole("dialog", {
		name: "Unsaved settings changes",
		exact: true,
	});
	await expect(prompt).toBeVisible();
	await prompt
		.getByRole("button", { name: "Keep editing", exact: true })
		.click();
	await expect(name).toHaveValue("Sample unsent settings draft");
	await expect(page).toHaveURL(/\/settings$/);
	await page.getByRole("link", { name: /Roles & permissions/i }).click();
	await expect(prompt).toBeVisible();
	await prompt
		.getByRole("button", { name: "Discard changes", exact: true })
		.click();
	await expect(
		page.getByRole("table", {
			name: "Permissions assigned to each fixed role",
			exact: true,
		}),
	).toBeVisible();
	await page.goBack();
	await expect(name).toHaveValue(before.settings.workspaceName);
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(after.settings).toEqual(before.settings);
	expect(after.activity).toEqual(before.activity);
});

test("a failed settings workspace read preserves the draft read-only until explicit refresh", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/settings");
	const name = page.getByLabel("Workspace name", { exact: true });
	await name.fill("Sample settings draft survives a failed read");
	let fail = true;
	await page.route("**/office.v1.OfficeService/GetWorkspace", async (route) => {
		if (fail)
			await route.fulfill({
				status: 503,
				json: {
					code: "unavailable",
					message: "Sample settings refresh unavailable",
				},
			});
		else await route.continue();
	});
	await page.context().setOffline(true);
	const failure = page.waitForResponse(
		(response) =>
			response.url().endsWith("/GetWorkspace") && response.status() === 503,
	);
	await page.context().setOffline(false);
	await failure;
	await expect(name).toHaveValue(
		"Sample settings draft survives a failed read",
	);
	await expect(name).toBeDisabled();
	await expect(
		page.getByRole("button", { name: "Save workspace settings", exact: true }),
	).toBeDisabled();
	fail = false;
	const refresh = page.waitForResponse(
		(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
	);
	await page
		.getByRole("button", { name: "Refresh workspace", exact: true })
		.click();
	await refresh;
	await expect(name).toHaveValue(
		"Sample settings draft survives a failed read",
	);
	await expect(name).toBeEnabled();
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(workspace.settings.workspaceName).not.toBe(
		"Sample settings draft survives a failed read",
	);
});
