import { expect, test } from "../e2e/github-fixtures";

test("GitHub repository review and explicit permissions remain legible", async ({
	office,
	github,
	page,
}, testInfo) => {
	const { token } = await office.bootstrap(false);
	expect(
		await (await office.rpc("GetGitHubStatus", {}, token)).json(),
	).toMatchObject({ sampleProvider: true });
	const project = (
		await (
			await office.rpc(
				"SaveProject",
				{
					project: {
						name: "Sample GitHub project",
						summary: "Repository access and explicit publishing permissions",
						status: "active",
					},
				},
				token,
			)
		).json()
	).project;
	await page.addInitScript(
		({ token, theme }) => {
			sessionStorage.setItem("office-office-session", token);
			localStorage.setItem("office-office-theme", theme);
		},
		{
			token,
			theme: testInfo.project.name.startsWith("dark") ? "dark" : "light",
		},
	);
	await page.route("**/office.v1.OfficeService/*GitHub*", async (route) => {
		const response = await route.fetch();
		const stable = (value: unknown): unknown => {
			if (Array.isArray(value)) return value.map(stable);
			if (!value || typeof value !== "object") return value;
			return Object.fromEntries(
				Object.entries(value).map(([key, item]) => [
					key,
					["checkedAt", "occurredAt"].includes(key)
						? "1894698000"
						: stable(item),
				]),
			);
		};
		await route.fulfill({ response, json: stable(await response.json()) });
	});
	await page.goto(`/projects?projectId=${project.id}`);
	await page
		.getByRole("button", { name: "GitHub connection", exact: true })
		.click();
	const dialog = page.getByRole("dialog", {
		name: "GitHub connection",
		exact: true,
	});
	await dialog
		.getByLabel("GitHub installation", { exact: true })
		.selectOption("7");
	await dialog
		.getByLabel("GitHub repository", { exact: true })
		.selectOption("11");
	await expect(
		dialog.getByText("Sample GitHub provider", { exact: true }),
	).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await page.mouse.move(0, 0);
	await expect(dialog).toHaveScreenshot("github-repository-review.png");
	await dialog
		.getByRole("button", { name: "Connect repository", exact: true })
		.click();
	await expect(
		dialog.getByText("Read-only — no publishers", { exact: true }),
	).toBeVisible();
	await expect(
		dialog.getByText("1 audit entries", { exact: true }),
	).toBeVisible();
	const publishing = dialog.getByRole("region", {
		name: "GitHub publishing permissions",
		exact: true,
	});
	await publishing.scrollIntoViewIfNeeded();
	await expect(publishing).toHaveScreenshot(
		"github-publishing-permissions.png",
	);
	expect(github.containsSecret(await page.content())).toBe(false);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth,
		),
	).toBe(false);
});
