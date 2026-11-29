import { expect, type Office, test } from "./fixtures";

type Member = {
	id: string;
	name: string;
	kind: "human" | "agent";
	role: string;
	status: string;
};

async function createHuman(
	office: Office,
	adminToken: string,
	{
		name,
		email,
		role = "member",
	}: { name: string; email: string; role?: string },
) {
	const response = await office.rpc(
		"SaveMember",
		{
			member: { name, email, kind: "human", role, status: "active" },
			password: "issue18-sample-member-password-123",
		},
		adminToken,
	);
	expect(
		response.ok(),
		"sample human is created through Office RPC",
	).toBeTruthy();
	const { member } = (await response.json()) as { member: Member };
	expect(member.status).toBe("active");
	return member;
}

async function createAgent(
	office: Office,
	adminToken: string,
	{ name, role = "manager" }: { name: string; role?: string },
) {
	const response = await office.rpc(
		"SaveMember",
		{ member: { name, kind: "agent", role, status: "active" } },
		adminToken,
	);
	expect(
		response.ok(),
		"sample AI teammate is created through Office RPC",
	).toBeTruthy();
	// A new AI identity returns an issuance-only secret. This test lists the member
	// and deliberately does not expose or persist that secret in browser state.
	const { member } = (await response.json()) as {
		member: Member;
		secret: string;
	};
	expect(member.status).toBe("active");
	expect(member.kind).toBe("agent");
	return member;
}

function teamUrl(
	base: string,
	filters: { q: string; kind: string; role: string; status: string },
	memberId: string,
) {
	const url = new URL("/team", base);
	url.searchParams.set("q", filters.q);
	url.searchParams.set("kind", filters.kind);
	url.searchParams.set("role", filters.role);
	url.searchParams.set("status", filters.status);
	url.searchParams.set("sourceKind", "member");
	url.searchParams.set("sourceId", memberId);
	return url.toString();
}

test("saving a teammate preserves a search that still matches their role", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const member = await createHuman(office, token, {
		name: "Sample Directory Teammate",
		email: "issue18-role-search@example.test",
		role: "manager",
	});
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.goto(`${office.url}/team?q=manager`);
	await page
		.getByRole("button", { name: `Open member: ${member.name}`, exact: true })
		.click();
	const details = page.getByRole("article", { name: member.name, exact: true });
	await details
		.getByRole("button", { name: "Edit teammate", exact: true })
		.click();
	const editor = page.getByRole("dialog", {
		name: "Edit team member",
		exact: true,
	});
	await expect(editor.getByLabel("Role", { exact: true })).toHaveValue(
		"manager",
	);
	await editor
		.getByLabel("Department", { exact: true })
		.fill("Sample Operations");
	const savedResponse = page.waitForResponse(
		(response) =>
			response.url().endsWith("/SaveMember") &&
			response.request().method() === "POST",
	);
	await editor
		.getByRole("button", { name: "Save changes", exact: true })
		.click();
	const response = await savedResponse;
	expect(response.ok(), "the real member update succeeds").toBeTruthy();
	const receipt = (await response.json()) as {
		member: Member & { department: string };
	};
	expect(receipt.member.id).toBe(member.id);
	expect(receipt.member.role).toBe("manager");
	expect(receipt.member.department).toBe("Sample Operations");
	await expect(editor).toHaveCount(0);
	await expect(page).toHaveURL(
		(url) => url.searchParams.get("q") === "manager",
	);
	await expect(
		page.getByRole("searchbox", { name: "Search team", exact: true }),
	).toHaveValue("manager");
	const row = page
		.getByRole("table", { name: "Team members", exact: true })
		.getByRole("row")
		.filter({ hasText: member.name });
	await expect(row).toBeVisible();
	await expect(row).toContainText("Manager");
	await expect(row).toContainText("Sample Operations");
});

test("closing a member hidden by filters returns focus to Team search", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const member = await createHuman(office, token, {
		name: "Sample focus teammate",
		email: "sample-focus@example.test",
	});
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.setViewportSize({ width: 1440, height: 1000 });
	await page.goto("/team");
	await page
		.getByRole("button", { name: `Open member: ${member.name}`, exact: true })
		.click();
	const field = page.getByLabel("Search team", { exact: true });
	await field.fill("No matching teammates");
	await page
		.getByRole("button", { name: "Close member details", exact: true })
		.click();
	await expect(field).toBeFocused();
});

test("an AI key activity source opens the actual key controls without revealing its secret", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const created = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample key source",
				kind: "agent",
				role: "member",
				status: "active",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const { agentKey, secret } = await created.json();
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/");
	const entry = page
		.getByRole("region", { name: "Recent activity", exact: true })
		.getByRole("listitem")
		.filter({ hasText: "Agent key created" });
	await entry
		.getByRole("link", { name: "Open related work", exact: true })
		.click();
	await expect(page).toHaveURL(
		new RegExp(`/settings\\?sourceKind=agent_key&sourceId=${agentKey.id}`),
	);
	const key = page.locator(`#source-agent_key-${agentKey.id}`);
	await expect(key).toContainText("Sample key source");
	await expect(
		key.getByRole("button", { name: "Revoke", exact: true }),
	).toBeVisible();
	await expect(page.getByText(secret, { exact: true })).toHaveCount(0);
});

test("unsupported editor URLs preserve readable peer and customer details for a Viewer", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const viewer = await createHuman(office, token, {
		name: "Sample restricted viewer",
		email: "sample-restricted@example.test",
		role: "viewer",
	});
	const peer = await createHuman(office, token, {
		name: "Sample protected peer",
		email: "sample-protected@example.test",
	});
	const created = await office.rpc(
		"SaveCustomer",
		{
			customer: {
				name: "Sample restricted customer",
				company: "Sample readable company",
				status: "lead",
			},
		},
		token,
	);
	expect(created.ok()).toBeTruthy();
	const customer = (await created.json()).customer;
	const login = await office.rpc("Login", {
		email: "sample-restricted@example.test",
		password: "issue18-sample-member-password-123",
	});
	expect(login.ok()).toBeTruthy();
	const viewerToken = (await login.json()).token;
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		viewerToken,
	);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/team?sourceKind=member&sourceId=${peer.id}&edit=profile`);
	await expect(
		page.getByRole("dialog", { name: peer.name, exact: true }),
	).toBeVisible();
	await expect(page.getByRole("alert")).toContainText(/only.*own profile/i);
	await expect(
		page.getByRole("dialog", { name: "Edit my profile", exact: true }),
	).toHaveCount(0);
	await page.goto(
		`/customers?sourceKind=customer&sourceId=${customer.id}&create=customer`,
	);
	await expect(
		page.getByRole("dialog", { name: customer.company, exact: true }),
	).toBeVisible();
	await expect(page.getByRole("alert")).toContainText(
		/role.*(create|edit).*customer|cannot.*customer/i,
	);
	await expect(
		page.getByRole("dialog", { name: "Add customer", exact: true }),
	).toHaveCount(0);
	const denied = await office.rpc(
		"SaveCustomer",
		{ customer: { ...customer, name: "Sample forbidden edit" } },
		viewerToken,
	);
	expect(denied.status()).toBe(403);
	expect(viewer.id).not.toBe(peer.id);
});

test("team filters and exact member selection survive reload and browser history", async ({
	office,
	page,
}) => {
	const { token: adminToken } = await office.bootstrap(false);
	const human = await createHuman(office, adminToken, {
		name: "Sample Human Teammate",
		email: "issue18-human@example.test",
	});
	const agent = await createAgent(office, adminToken, {
		name: "Sample AI Teammate",
	});
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		adminToken,
	);

	const humanFilters = {
		q: "Sample",
		kind: "human",
		role: "member",
		status: "active",
	};
	const agentFilters = {
		q: "Sample",
		kind: "agent",
		role: "manager",
		status: "active",
	};
	await page.goto(teamUrl(office.url, humanFilters, human.id));
	await expect(page.getByRole("article", { name: human.name })).toBeVisible();
	await expect(page.getByRole("article", { name: agent.name })).toHaveCount(0);
	await expect(page).toHaveURL(/q=Sample/);
	await expect(page).toHaveURL(/kind=human/);
	await expect(page).toHaveURL(/role=member/);
	await expect(page).toHaveURL(/status=active/);
	await expect(page).toHaveURL(new RegExp(`sourceId=${human.id}`));

	await page.goto(teamUrl(office.url, agentFilters, agent.id));
	await expect(page.getByRole("article", { name: agent.name })).toBeVisible();
	await expect(page.getByRole("article", { name: human.name })).toHaveCount(0);
	await expect(page).toHaveURL(/kind=agent/);
	await expect(page).toHaveURL(/role=manager/);

	await page.goBack();
	await expect(page.getByRole("article", { name: human.name })).toBeVisible();
	await expect(page).toHaveURL(/kind=human/);
	await expect(page).toHaveURL(new RegExp(`sourceId=${human.id}`));
	await page.goForward();
	await expect(page.getByRole("article", { name: agent.name })).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`sourceId=${agent.id}`));

	await page.reload();
	await expect(page.getByRole("article", { name: agent.name })).toBeVisible();
	await expect(page).toHaveURL(/q=Sample/);
	await expect(page).toHaveURL(/kind=agent/);
	await expect(page).toHaveURL(/role=manager/);
	await expect(page).toHaveURL(/status=active/);
	await expect(page).toHaveURL(new RegExp(`sourceId=${agent.id}`));
});

test("a missing selected member shows recovery without selecting another teammate", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const existing = await createHuman(office, token, {
		name: "Sample Existing Teammate",
		email: "issue18-existing@example.test",
	});
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	const url = new URL("/team", office.url);
	url.searchParams.set("q", "Sample");
	url.searchParams.set("kind", "human");
	url.searchParams.set("role", "member");
	url.searchParams.set("status", "active");
	url.searchParams.set("sourceKind", "member");
	url.searchParams.set("sourceId", "missing-member-id");
	await page.goto(url.toString());

	await expect(
		page.getByText(
			/selected (member|teammate).*(unavailable|not found)|member.*(unavailable|not found)/i,
		),
	).toBeVisible();
	await expect(page.getByRole("article", { name: existing.name })).toHaveCount(
		0,
	);
	await expect(page).toHaveURL(/sourceId=missing-member-id/);
});

test("a Viewer can inspect a teammate and edit only their own profile", async ({
	office,
	page,
}) => {
	const { token: adminToken } = await office.bootstrap(false);
	const peer = await createHuman(office, adminToken, {
		name: "Sample Peer Teammate",
		email: "issue18-peer@example.test",
	});
	const viewerEmail = "issue18-profile-viewer@example.test";
	const viewerPassword = "issue18-profile-viewer-password-123";
	const createdViewer = await office.rpc(
		"SaveMember",
		{
			member: {
				name: "Sample Profile Viewer",
				email: viewerEmail,
				kind: "human",
				role: "viewer",
				status: "active",
			},
			password: viewerPassword,
		},
		adminToken,
	);
	expect(
		createdViewer.ok(),
		"Viewer is created through Office RPC",
	).toBeTruthy();
	const { member: viewer } = (await createdViewer.json()) as { member: Member };
	const login = await office.rpc("Login", {
		email: viewerEmail,
		password: viewerPassword,
	});
	expect(login.ok(), "Viewer signs in through Office RPC").toBeTruthy();
	const { token } = (await login.json()) as { token: string };

	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`${office.url}/team`);
	await page
		.getByRole("button", { name: `Open member: ${peer.name}`, exact: true })
		.click();

	const peerDetail = page.getByRole("dialog", { name: peer.name, exact: true });
	await expect(peerDetail).toBeVisible();
	await expect(peerDetail).toContainText(peer.name);
	await expect(
		page.getByRole("button", {
			name: /add member|edit teammate|edit member|rotate.*key|revoke.*key/i,
		}),
	).toHaveCount(0);
	await expect(
		peerDetail.getByRole("button", { name: "Edit my profile", exact: true }),
	).toHaveCount(0);
	await peerDetail
		.getByRole("button", { name: "Close member details", exact: true })
		.click();
	await page
		.getByRole("button", { name: `Open member: ${viewer.name}`, exact: true })
		.click();
	const selfDetail = page.getByRole("dialog", {
		name: viewer.name,
		exact: true,
	});

	await selfDetail
		.getByRole("button", { name: "Edit my profile", exact: true })
		.click();
	const ownProfile = page.getByRole("dialog", {
		name: "Edit my profile",
		exact: true,
	});
	await expect(ownProfile).toBeVisible();
	await expect(ownProfile).toContainText(viewer.name);
	await expect(ownProfile.getByLabel("Bio", { exact: true })).toBeVisible();
	await expect(ownProfile.getByLabel(/Profile picture/i).first()).toBeVisible();
	await expect(
		ownProfile.getByLabel(/Role|Status|User type|Password|Credential/i),
	).toHaveCount(0);
	await expect(
		ownProfile.getByRole("button", {
			name: /add member|edit teammate|rotate.*key|revoke.*key/i,
		}),
	).toHaveCount(0);
});
