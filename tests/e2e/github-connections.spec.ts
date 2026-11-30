import { expect, test } from "./fixtures";

test("browser project history closes GitHub controls and does not reopen an old dialog", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const projects = [];
	for (const name of ["Sample GitHub history A", "Sample GitHub history B"])
		projects.push(
			(
				await (
					await office.rpc(
						"SaveProject",
						{ project: { name, status: "active" } },
						token,
					)
				).json()
			).project,
		);
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`/projects?projectId=${projects[1].id}`);
	await page
		.getByLabel("Project", { exact: true })
		.selectOption(projects[0].id);
	await page
		.getByRole("button", { name: "GitHub connection", exact: true })
		.click();
	await expect(
		page.getByRole("dialog", { name: "GitHub connection", exact: true }),
	).toBeVisible();
	await page.goBack();
	await expect(
		page.getByRole("heading", { name: projects[1].name, exact: true }),
	).toBeVisible();
	await expect(
		page.getByRole("dialog", { name: "GitHub connection", exact: true }),
	).toHaveCount(0);
	await page.goForward();
	await expect(
		page.getByRole("heading", { name: projects[0].name, exact: true }),
	).toBeVisible();
	await expect(
		page.getByRole("dialog", { name: "GitHub connection", exact: true }),
	).toHaveCount(0);
});

test("an unconfigured GitHub App reports honest setup state without fabricated installations", async ({
	office,
}) => {
	const { token } = await office.bootstrap(false);
	const status = await office.rpc("GetGitHubStatus", {}, token);
	expect(status.status()).toBe(200);
	const setup = await status.json();
	expect(setup.configured ?? false).toBe(false);
	expect(setup.webhookPath).toBe("/integrations/github/webhook");
	expect(setup.outboundFields).toEqual(["title", "description", "state"]);
	const installations = await office.rpc("ListGitHubInstallations", {}, token);
	expect(await installations.json()).toMatchObject({
		code: "failed_precondition",
	});
	const workspace = await (await office.rpc("GetWorkspace", {}, token)).json();
	expect(workspace.projects ?? []).toEqual([]);
});

test("GitHub management authenticates and checks the live role before provider configuration", async ({
	office,
}) => {
	const { token } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample GitHub viewer",
				email: "github-viewer@example.test",
				kind: "human",
				role: "viewer",
				status: "active",
			},
			password: "sample-viewer-password-123",
		},
		token,
	);
	expect(created.ok()).toBe(true);
	const login = await office.rpc("Login", {
		email: "github-viewer@example.test",
		password: "sample-viewer-password-123",
	});
	expect(login.ok()).toBe(true);
	const viewer = (await login.json()).token;
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	for (const method of [
		"ListGitHubInstallations",
		"ListGitHubRepositories",
		"ConnectGitHubRepository",
		"SetGitHubPublishers",
		"DisconnectGitHubRepository",
	]) {
		const denied = await office.rpc(
			method,
			{ projectId: "nonexistent-project" },
			viewer,
		);
		expect(denied.status(), method).toBe(403);
		const anonymous = await office.rpc(method, {
			projectId: "nonexistent-project",
		});
		expect(anonymous.status(), method).toBe(401);
	}
	expect(await (await office.rpc("GetWorkspace", {}, token)).json()).toEqual(
		before,
	);
});

test("a real project starts disconnected and cannot acquire publishing access without a verified repository", async ({
	office,
}) => {
	const { token } = await office.bootstrap(false);
	const projectReply = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample GitHub project", status: "active" } },
		token,
	);
	expect(projectReply.ok()).toBe(true);
	const project = (await projectReply.json()).project;
	const before = await (await office.rpc("GetWorkspace", {}, token)).json();
	const status = await office.rpc(
		"GetGitHubConnection",
		{ projectId: project.id },
		token,
	);
	expect(status.status()).toBe(200);
	expect((await status.json()).connection).toBeUndefined();
	const grant = await office.rpc(
		"SetGitHubPublishers",
		{
			projectId: project.id,
			expectedRevision: 0,
			memberIds: [before.currentUser.id],
		},
		token,
	);
	expect(await grant.json()).toMatchObject({ code: "failed_precondition" });
	const connect = await office.rpc(
		"ConnectGitHubRepository",
		{
			projectId: project.id,
			installationId: "123",
			repositoryId: "456",
			expectedRevision: 0,
		},
		token,
	);
	expect(await connect.json()).toMatchObject({ code: "failed_precondition" });
	expect(await (await office.rpc("GetWorkspace", {}, token)).json()).toEqual(
		before,
	);
	await office.restart();
	const after = await office.rpc(
		"GetGitHubConnection",
		{ projectId: project.id },
		token,
	);
	expect(after.status()).toBe(200);
	expect((await after.json()).connection).toBeUndefined();
});

test("project GitHub controls show honest unconfigured state without fabricated connections", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const saved = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample GitHub controls", status: "active" } },
		token,
	);
	expect(saved.ok()).toBe(true);
	const project = (await saved.json()).project;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`/projects?projectId=${project.id}`);
	await expect(
		page.getByRole("heading", { name: project.name, exact: true }),
	).toBeVisible();
	const open = page.getByRole("button", {
		name: "GitHub connection",
		exact: true,
	});
	await open.click();
	const dialog = page.getByRole("dialog", {
		name: "GitHub connection",
		exact: true,
	});
	await expect(dialog).toBeVisible();
	await expect(
		dialog.getByText("No GitHub repository connected", { exact: true }),
	).toBeVisible();
	await expect(dialog.getByText(/GitHub App is not configured/)).toBeVisible();
	await expect(
		dialog.getByRole("button", { name: "Connect repository", exact: true }),
	).toHaveCount(0);
	await dialog
		.getByRole("button", { name: "Close GitHub connection", exact: true })
		.click();
	await expect(dialog).toHaveCount(0);
	await expect(open).toBeFocused();
});

test("a failed GitHub connection read is retryable and never shown as a disconnected success", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const saved = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample GitHub read recovery", status: "active" } },
		token,
	);
	const project = (await saved.json()).project;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	let fail = true;
	await page.route(
		"**/office.v1.OfficeService/GetGitHubConnection",
		async (route) => {
			if (fail)
				await route.fulfill({
					status: 503,
					json: {
						code: "unavailable",
						message: "Sample GitHub connection read unavailable",
					},
				});
			else await route.continue();
		},
	);
	await page.goto(`/projects?projectId=${project.id}`);
	await expect(
		page.getByRole("heading", { name: project.name, exact: true }),
	).toBeVisible();
	await page
		.getByRole("button", { name: "GitHub connection", exact: true })
		.click();
	const dialog = page.getByRole("dialog", {
		name: "GitHub connection",
		exact: true,
	});
	await expect(
		dialog.getByRole("button", { name: "Retry connection", exact: true }),
	).toBeVisible();
	await expect(
		dialog.getByText("No GitHub repository connected", { exact: true }),
	).toHaveCount(0);
	fail = false;
	await dialog
		.getByRole("button", { name: "Retry connection", exact: true })
		.click();
	await expect(
		dialog.getByText("No GitHub repository connected", { exact: true }),
	).toBeVisible();
});

test("a Viewer can inspect project connection state without installation discovery or write controls", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const saved = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample Viewer GitHub project", status: "active" } },
		token,
	);
	const project = (await saved.json()).project;
	await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample GitHub UI viewer",
				email: "github-ui-viewer@example.test",
				kind: "human",
				role: "viewer",
				status: "active",
			},
			password: "sample-github-viewer-password-123",
		},
		token,
	);
	const login = await office.rpc("Login", {
		email: "github-ui-viewer@example.test",
		password: "sample-github-viewer-password-123",
	});
	const viewer = (await login.json()).token;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		viewer,
	);
	const management: string[] = [];
	page.on("request", (request) => {
		if (
			/\/(ListGitHubInstallations|ListGitHubRepositories)$/.test(request.url())
		)
			management.push(request.url().split("/").at(-1) ?? "");
	});
	await page.goto(`/projects?projectId=${project.id}`);
	await expect(
		page.getByRole("heading", { name: project.name, exact: true }),
	).toBeVisible();
	await page
		.getByRole("button", { name: "GitHub connection", exact: true })
		.click();
	const dialog = page.getByRole("dialog", {
		name: "GitHub connection",
		exact: true,
	});
	await expect(
		dialog.getByText("No GitHub repository connected", { exact: true }),
	).toBeVisible();
	for (const name of [
		"Connect repository",
		"Save publishing access",
		"Disconnect repository",
	])
		await expect(dialog.getByRole("button", { name, exact: true })).toHaveCount(
			0,
		);
	expect(management).toEqual([]);
});
