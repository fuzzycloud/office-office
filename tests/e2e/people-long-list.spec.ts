import { expect, type Office, test } from "./fixtures";

type Customer = {
	id: string;
	name: string;
	company: string;
	notes: string;
};

type Member = {
	id: string;
	name: string;
	bio: string;
	kind: string;
	status: string;
};

async function expectNoHorizontalOverflow(
	page: import("@playwright/test").Page,
) {
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		)
		.toBeTruthy();
}

async function goToTeamOnMobile(page: import("@playwright/test").Page) {
	await page
		.getByRole("button", { name: "Open navigation", exact: true })
		.click();
	await page
		.getByRole("dialog", { name: "Workspace navigation", exact: true })
		.getByRole("link", { name: "Team", exact: true })
		.click();
}

async function saveCustomer(office: Office, token: string, index: number) {
	const suffix = String(index).padStart(2, "0");
	const name = `Sample Long List Contact ${suffix} with extended context`;
	const company = `Sample Long List Company ${suffix} — Research and customer operations`;
	const notes = `Sample customer notes ${suffix}. ${"This longer context wraps in the details view and must remain readable in full. ".repeat(7)}`;
	const response = await office.rpc(
		"SaveCustomer",
		{
			customer: {
				name,
				company,
				email: `issue18-customer-${suffix}@sample.test`,
				status: "active",
				notes,
			},
		},
		token,
	);
	expect(
		response.ok(),
		`sample customer ${suffix} is saved through RPC`,
	).toBeTruthy();
	const { customer } = (await response.json()) as { customer: Customer };
	return customer;
}

async function savePendingHuman(office: Office, token: string, index: number) {
	const suffix = String(index).padStart(2, "0");
	const name = `Sample Long List Teammate ${suffix} with extended identity`;
	const bio = `Sample teammate bio ${suffix}. ${"This longer profile description wraps in the details view and must remain readable in full. ".repeat(7)}`;
	const response = await office.rpc(
		"SaveMember",
		{
			member: {
				name,
				email: `issue18-teammate-${suffix}@sample.test`,
				kind: "human",
				role: "member",
				status: "pending",
				bio,
			},
		},
		token,
	);
	expect(
		response.ok(),
		`sample teammate ${suffix} is saved through RPC`,
	).toBeTruthy();
	const { member } = (await response.json()) as { member: Member };
	expect(member.status).toBe("pending");
	return member;
}

test("long customer and team lists fit mobile and preserve exact detail at desktop width", async ({
	office,
	page,
}) => {
	const { token } = await office.bootstrap(false);
	const records: { customers: Customer[]; members: Member[] } = {
		customers: [],
		members: [],
	};
	for (let index = 1; index <= 35; index += 1) {
		records.customers.push(await saveCustomer(office, token, index));
		records.members.push(await savePendingHuman(office, token, index));
	}
	const lastCustomer = records.customers.at(-1);
	const lastMember = records.members.at(-1);
	if (!lastCustomer || !lastMember)
		throw new Error("Long-list RPC seeds are missing");

	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto(`${office.url}/customers`);
	const customerList = page.getByRole("region", {
		name: "Customer list",
		exact: true,
	});
	await expect(customerList.getByRole("article")).toHaveCount(35);
	await expectNoHorizontalOverflow(page);
	await page
		.getByRole("searchbox", { name: "Search customers", exact: true })
		.fill(lastCustomer.company);
	await page
		.getByRole("button", {
			name: `Open customer: ${lastCustomer.company}`,
			exact: true,
		})
		.click();
	const customerDetail = page.getByRole("article", {
		name: lastCustomer.company,
		exact: true,
	});
	await expect(customerDetail).toBeVisible();
	await expect(
		customerDetail.getByRole("region", { name: "Customer notes", exact: true }),
	).toContainText(lastCustomer.notes);
	const selectedCustomerUrl = page.url();
	await expect(new URL(selectedCustomerUrl).searchParams.get("sourceId")).toBe(
		lastCustomer.id,
	);
	await expectNoHorizontalOverflow(page);

	await page.setViewportSize({ width: 1440, height: 1000 });
	await expect(page).toHaveURL(selectedCustomerUrl);
	await expect(customerDetail).toBeVisible();
	await expect(
		customerDetail.getByRole("region", { name: "Customer notes", exact: true }),
	).toContainText(lastCustomer.notes);
	await expectNoHorizontalOverflow(page);
	await page
		.getByRole("button", { name: "Close customer details", exact: true })
		.click();

	await page.setViewportSize({ width: 390, height: 844 });
	await goToTeamOnMobile(page);
	const teamDirectory = page.getByRole("region", {
		name: "Team directory",
		exact: true,
	});
	await expect(teamDirectory.locator("tbody tr")).toHaveCount(36);
	await expectNoHorizontalOverflow(page);
	await page
		.getByRole("searchbox", { name: "Search team", exact: true })
		.fill(lastMember.name);
	await page
		.getByRole("button", {
			name: `Open member: ${lastMember.name}`,
			exact: true,
		})
		.click();
	const memberDialog = page.getByRole("dialog", {
		name: lastMember.name,
		exact: true,
	});
	await expect(memberDialog).toBeVisible();
	const memberDetail = memberDialog.getByRole("article", {
		name: lastMember.name,
		exact: true,
	});
	await expect(memberDetail).toBeVisible();
	await expect(
		memberDetail.getByRole("region", { name: "Member bio", exact: true }),
	).toContainText(lastMember.bio);
	const selectedMemberUrl = page.url();
	await expect(new URL(selectedMemberUrl).searchParams.get("sourceId")).toBe(
		lastMember.id,
	);
	await expectNoHorizontalOverflow(page);

	await page.setViewportSize({ width: 1440, height: 1000 });
	await expect(page).toHaveURL(selectedMemberUrl);
	await expect(memberDetail).toBeVisible();
	await expect(
		memberDetail.getByRole("region", { name: "Member bio", exact: true }),
	).toContainText(lastMember.bio);
	await expectNoHorizontalOverflow(page);
	await page
		.getByRole("button", { name: "Close member details", exact: true })
		.click();
});
