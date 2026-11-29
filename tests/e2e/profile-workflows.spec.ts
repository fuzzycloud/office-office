import { expect, test } from "./fixtures";

test("workspace refresh preserves a dirty self-profile instead of silently adopting another writer", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/settings");
	const bio = page.getByRole("textbox", { name: "Bio", exact: true });
	await bio.fill("Sample unsent local biography");
	const updated = await office.rpc(
		"SaveProfile",
		{
			bio: "Sample profile from another client",
			avatarUrl: "",
			avatarFileId: "",
		},
		token,
	);
	expect(updated.ok()).toBeTruthy();
	await page
		.getByLabel("Workspace name", { exact: true })
		.fill("Sample refreshed office");
	await page
		.getByRole("button", { name: "Save workspace settings", exact: true })
		.click();
	await expect(
		page.getByRole("complementary", { name: "Workspace sidebar", exact: true }),
	).toContainText("Sample refreshed office");
	await expect(bio).toHaveValue("Sample unsent local biography");
	await expect(page.getByRole("alert")).toContainText(
		/profile changed|saved profile.*changed/i,
	);
	await page
		.getByRole("button", { name: "Reload saved profile", exact: true })
		.click();
	await expect(bio).toHaveValue("Sample profile from another client");
});

test("a pending profile write blocks picture changes and keeps the submitted bio", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/settings");
	const bio = page.getByRole("textbox", { name: "Bio", exact: true });
	await bio.fill("Sample biography submitted once");
	let release!: () => void;
	let markCommitted!: () => void;
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	const committed = new Promise<void>((resolve) => {
		markCommitted = resolve;
	});
	let writes = 0;
	await page.route("**/SaveProfile", async (route) => {
		writes++;
		const response = await route.fetch();
		expect(response.ok()).toBeTruthy();
		markCommitted();
		await held;
		await route.fulfill({ response });
	});
	try {
		await page
			.getByRole("button", { name: "Save profile", exact: true })
			.click();
		await committed;
		await expect(
			page.getByRole("button", {
				name: "Choose existing picture",
				exact: true,
			}),
		).toBeDisabled();
		await expect(bio).toBeDisabled();
		await expect(
			page.getByRole("button", { name: "Save profile", exact: true }),
		).toBeDisabled();
		expect(writes).toBe(1);
	} finally {
		release();
	}
	await expect(page.getByRole("status")).toHaveText("Profile saved.");
	const current = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(current.currentUser.bio).toBe("Sample biography submitted once");
	expect(writes).toBe(1);
});

test("a failed self-profile save keeps bio and hosted picture drafts until a successful retry", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/settings");
	const bio = page.getByRole("textbox", { name: "Bio", exact: true });
	const picture = page.getByRole("textbox", {
		name: "Profile picture URL (hosted HTTPS image)",
		exact: true,
	});
	const draft = {
		bio: "Sample profile draft preserved after failure.\nStill unsaved until retry.",
		avatarUrl: "https://example.test/sample-profile.png",
	};
	const baseline = await (await office.rpc("GetWorkspace", {}, token)).json();
	await bio.fill(draft.bio);
	await picture.fill(draft.avatarUrl);
	await page.route(
		"**/office.v1.OfficeService/SaveProfile",
		(route) =>
			route.fulfill({
				status: 503,
				contentType: "application/json",
				body: JSON.stringify({
					code: "unavailable",
					message: "Sample temporary profile save failure",
				}),
			}),
		{ times: 1 },
	);
	await page.getByRole("button", { name: "Save profile", exact: true }).click();
	await expect(page.getByRole("alert")).toContainText(
		"Sample temporary profile save failure",
	);
	await expect(bio).toHaveValue(draft.bio);
	await expect(picture).toHaveValue(draft.avatarUrl);
	await expect(page.getByText("Profile saved.", { exact: true })).toHaveCount(
		0,
	);
	const unchanged = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(unchanged.currentUser).toEqual(baseline.currentUser);
	const savedResponse = page.waitForResponse(
		"**/office.v1.OfficeService/SaveProfile",
	);
	await page.getByRole("button", { name: "Save profile", exact: true }).click();
	const response = await savedResponse;
	expect(response.ok()).toBeTruthy();
	expect((await response.json()).member).toMatchObject({
		id: baseline.currentUser.id,
		...draft,
	});
	await expect(page.getByText("Profile saved.", { exact: true })).toBeVisible();
	await expect(bio).toHaveValue(draft.bio);
	await expect(picture).toHaveValue(draft.avatarUrl);
	const confirmed = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(confirmed.currentUser).toMatchObject({
		id: baseline.currentUser.id,
		...draft,
	});
});
