import { randomUUID } from "node:crypto";

test("an empty installation list offers installation and explicit discovery refresh", async ({
	office,
	github,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	expect(
		await (await office.rpc("GetGitHubStatus", {}, token)).json(),
	).toMatchObject({ sampleProvider: true });
	const project = (
		await (
			await office.rpc(
				"SaveProject",
				{ project: { name: "Sample App setup", status: "active" } },
				token,
			)
		).json()
	).project;
	github.state.installationState = "revoked";
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`/projects?projectId=${project.id}`);
	await page
		.getByRole("button", { name: "GitHub connection", exact: true })
		.click();
	const dialog = page.getByRole("dialog", {
		name: "GitHub connection",
		exact: true,
	});
	await expect(
		dialog.getByText("No GitHub installations on this page.", { exact: true }),
	).toBeVisible();
	await expect(
		dialog.getByRole("link", { name: "Install GitHub App", exact: true }),
	).toHaveAttribute(
		"href",
		"https://github.com/apps/sample-office-app/installations/new",
	);
	github.state.installationState = "active";
	await dialog
		.getByRole("button", { name: "Refresh installations", exact: true })
		.click();
	await expect(
		dialog
			.getByLabel("GitHub installation", { exact: true })
			.getByRole("option", {
				name: "sample-org (installation 7)",
				exact: true,
			}),
	).toHaveCount(1);
});

import { expect, test } from "./github-fixtures";

test("configured provider is explicitly labelled as a sample before discovery", async ({
	office,
	github,
}) => {
	const { token } = await office.bootstrap(false);
	const response = await office.rpc("GetGitHubStatus", {}, token);
	expect(response.ok()).toBe(true);
	expect(await response.json()).toMatchObject({
		configured: true,
		sampleProvider: true,
	});
	expect(github.requests).toEqual([]);
});

test("repository connection, explicit grant, failed refresh and disconnect use verified receipts", async ({
	office,
	github,
	page,
}) => {
	const { token, user } = await office.bootstrap(false);
	expect(
		await (await office.rpc("GetGitHubStatus", {}, token)).json(),
	).toMatchObject({ sampleProvider: true });
	const saved = await office.rpc(
		"SaveProject",
		{ project: { name: "Sample connected project", status: "active" } },
		token,
	);
	const project = (await saved.json()).project;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`/projects?projectId=${project.id}`);
	await page
		.getByRole("button", { name: "GitHub connection", exact: true })
		.click();
	const dialog = page.getByRole("dialog", {
		name: "GitHub connection",
		exact: true,
	});
	await expect(
		dialog.getByText("Sample GitHub provider", { exact: true }),
	).toBeVisible();
	await dialog
		.getByLabel("GitHub installation", { exact: true })
		.selectOption("7");
	await dialog
		.getByLabel("GitHub repository", { exact: true })
		.selectOption("11");
	await dialog
		.getByRole("button", { name: "Connect repository", exact: true })
		.click();
	await expect(
		dialog.getByText("Read-only — no publishers", { exact: true }),
	).toBeVisible();
	const read = async () =>
		(
			await (
				await office.rpc(
					"GetGitHubConnection",
					{ projectId: project.id },
					token,
				)
			).json()
		).connection;
	expect(await read()).toMatchObject({
		sample: true,
		revision: 1,
		status: "connected",
	});
	expect((await read()).publisherIds ?? []).toEqual([]);
	const grants = dialog.getByRole("region", {
		name: "GitHub publishing permissions",
	});
	await expect(
		grants.getByText(/Exported fields: title, description, state/),
	).toBeVisible();
	await grants.getByRole("checkbox", { name: /E2E Admin/ }).check();
	// A failed mutation preserves both the selection and the observed revision.
	github.failNext("/app/installations/7");
	await grants
		.getByRole("button", { name: "Save publishing access", exact: true })
		.click();
	await expect(
		dialog.getByText(/Reload the connection to check its current state/),
	).toBeVisible();
	await expect(
		grants.getByRole("checkbox", { name: /E2E Admin/ }),
	).toBeChecked();
	expect((await read()).publisherIds ?? []).toEqual([]);
	await grants
		.getByRole("button", { name: "Save publishing access", exact: true })
		.click();
	await expect(
		dialog.getByText("Publishing access saved.", { exact: true }),
	).toBeVisible();
	expect(await read()).toMatchObject({ publisherIds: [user.id], revision: 2 });
	await office.restart();
	expect(await read()).toMatchObject({
		publisherIds: [user.id],
		revision: 2,
		sample: true,
	});
	github.state.visibility = "public";
	await dialog
		.getByRole("button", { name: "Refresh connection", exact: true })
		.click();
	await expect(
		dialog.getByText("Connection checked: connected.", { exact: true }),
	).toBeVisible();
	expect(await read()).toMatchObject({
		revision: 3,
		repository: { visibility: "public" },
	});
	expect((await read()).publisherIds ?? []).toEqual([]);
	await expect(
		grants.getByText(/Public repository issues are visible to everyone/),
	).toBeVisible();
	await dialog
		.getByRole("button", { name: "Disconnect repository", exact: true })
		.click();
	await page
		.getByRole("dialog", { name: "Disconnect GitHub repository?", exact: true })
		.getByRole("button", { name: "Confirm disconnect" })
		.click();
	await expect(
		dialog.getByText("Repository disconnected.", { exact: true }),
	).toBeVisible();
	expect(await read()).toMatchObject({ status: "disconnected", revision: 4 });
	const audit = await (
		await office.rpc("ListGitHubAudit", { projectId: project.id }, token)
	).json();
	expect(
		audit.entries.map((entry: { action: string }) => entry.action),
	).toEqual(["disconnect", "refresh", "grant_publish", "connect"]);
	expect(
		github.containsSecret(
			JSON.stringify({
				connection: await read(),
				audit,
				html: await page.content(),
			}),
		),
	).toBe(false);
	const tokenRequests = github.requests.filter(
		(request) => request.method === "POST",
	);
	expect(tokenRequests.length).toBeGreaterThan(0);
	for (const request of tokenRequests) {
		expect(request.path).toBe("/app/installations/7/access_tokens");
		if (request.permissions?.issues)
			expect(request.repositoryIds).toEqual(["11"]);
		else expect(request.permissions).toEqual({ metadata: "read" });
	}
});

test("signed suspension retires grants once, rejects tampering, and never restores approval", async ({
	office,
	github,
	request,
}) => {
	const { token, user } = await office.bootstrap(false);
	expect(
		await (await office.rpc("GetGitHubStatus", {}, token)).json(),
	).toMatchObject({ sampleProvider: true });
	const project = (
		await (
			await office.rpc(
				"SaveProject",
				{ project: { name: "Sample lifecycle project", status: "active" } },
				token,
			)
		).json()
	).project;
	const connected = await office.rpc(
		"ConnectGitHubRepository",
		{ projectId: project.id, installationId: "7", repositoryId: "11" },
		token,
	);
	expect(connected.ok()).toBe(true);
	const granted = await office.rpc(
		"SetGitHubPublishers",
		{
			projectId: project.id,
			expectedRevision: 1,
			memberIds: [user.id],
			repositoryId: "11",
			visibility: "private",
			outboundFields: ["title", "description", "state"],
		},
		token,
	);
	expect(granted.ok()).toBe(true);
	const delivery = randomUUID();
	const body = JSON.stringify({
		action: "suspend",
		installation: { id: 7, app_id: 42 },
	});
	const headers = {
		"Content-Type": "application/json",
		"X-GitHub-Event": "installation",
		"X-GitHub-Delivery": delivery,
		"X-Hub-Signature-256": github.sign(body),
	};
	const url = `${office.url}/integrations/github/webhook`;
	expect(
		(await request.post(url, { data: `${body} `, headers })).status(),
	).toBe(403);
	expect((await request.post(url, { data: body, headers })).ok()).toBe(true);
	await office.restart();
	expect((await request.post(url, { data: body, headers })).ok()).toBe(true);
	const read = async () =>
		(
			await (
				await office.rpc(
					"GetGitHubConnection",
					{ projectId: project.id },
					token,
				)
			).json()
		).connection;
	expect(await read()).toMatchObject({ status: "suspended", revision: 3 });
	expect((await read()).publisherIds ?? []).toEqual([]);
	const refreshed = await office.rpc(
		"RefreshGitHubConnection",
		{ projectId: project.id, expectedRevision: 3 },
		token,
	);
	expect(refreshed.ok()).toBe(true);
	expect(await read()).toMatchObject({ status: "connected", revision: 4 });
	expect((await read()).publisherIds ?? []).toEqual([]);
	const audit = await (
		await office.rpc("ListGitHubAudit", { projectId: project.id }, token)
	).json();
	expect(audit.totalCount).toBe(4);
	expect(
		github.containsSecret(JSON.stringify({ connection: await read(), audit })),
	).toBe(false);
});
