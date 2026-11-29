import { expect, test } from "./fixtures";

test.use({ timezoneId: "UTC" });

test("edited gap and repeated times require a real workspace-zone resolution before a post can be saved", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		(
			await office.rpc(
				"SaveSettings",
				{ settings: { ...workspace.settings, timezone: "America/New_York" } },
				token,
			)
		).ok(),
	).toBeTruthy();
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/social");
	await page.getByRole("button", { name: "Compose post", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Add post", exact: true });
	const content = "Sample explicit later autumn occurrence";
	await editor.getByLabel("Post content", { exact: true }).fill(content);
	await editor.getByLabel("Status", { exact: true }).selectOption("queued");
	let saves = 0;
	page.on("request", (request) => {
		if (request.url().endsWith("/SavePost")) saves++;
	});
	await editor
		.getByLabel("Scheduled time", { exact: true })
		.fill("2026-03-08T02:30");
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(
		editor.getByLabel("Scheduled time", { exact: true }),
	).toHaveAttribute("aria-invalid", "true");
	await expect(editor).toContainText(
		"This time does not exist in America/New_York",
	);
	expect(saves).toBe(0);
	await editor
		.getByLabel("Scheduled time", { exact: true })
		.fill("2026-11-01T01:30");
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor).toContainText("Choose the earlier or later occurrence");
	expect(saves).toBe(0);
	const occurrence = editor.getByLabel("Schedule occurrence", { exact: true });
	await expect(occurrence.locator("option[value=later]")).toHaveText(
		"Later occurrence (UTC-05:00)",
	);
	await occurrence.selectOption("later");
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor).toHaveCount(0);
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		after.posts.find((post: { content: string }) => post.content === content),
	).toMatchObject({ scheduledAt: "2026-11-01T06:30:00.000Z", revision: 1 });
	expect(saves).toBe(1);
});

test("a live workspace-zone change leaves the open editor in its captured zone", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(true);
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		(
			await office.rpc(
				"SaveSettings",
				{ settings: { ...workspace.settings, timezone: "Asia/Kolkata" } },
				token,
			)
		).ok(),
	).toBeTruthy();
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/social");
	await page.getByRole("button", { name: "Compose post", exact: true }).click();
	const editor = page.getByRole("dialog", { name: "Add post", exact: true });
	const content = "Sample draft with frozen workspace zone";
	await editor.getByLabel("Post content", { exact: true }).fill(content);
	await editor
		.getByLabel("Scheduled time", { exact: true })
		.fill("2030-01-16T03:00");
	expect(
		(
			await office.rpc(
				"SaveSettings",
				{ settings: { ...workspace.settings, timezone: "America/New_York" } },
				token,
			)
		).ok(),
	).toBeTruthy();
	await page.context().setOffline(true);
	const refresh = page.waitForResponse(
		(response) => response.url().endsWith("/GetWorkspace") && response.ok(),
	);
	await page.context().setOffline(false);
	expect((await refresh).ok()).toBeTruthy();
	await expect(editor).toContainText("This draft keeps Asia/Kolkata");
	await expect(
		editor.getByLabel("Scheduled time", { exact: true }),
	).toHaveValue("2030-01-16T03:00");
	await editor.getByRole("button", { name: "Add post", exact: true }).click();
	await expect(editor).toHaveCount(0);
	const after = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(
		after.posts.find((post: { content: string }) => post.content === content),
	).toMatchObject({ scheduledAt: "2030-01-15T21:30:00.000Z", revision: 1 });
});
