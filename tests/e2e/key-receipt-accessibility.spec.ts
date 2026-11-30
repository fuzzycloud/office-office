import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixtures";

for (const theme of ["light", "dark"]) {
	test(`One-time AI key receipt contrast: ${theme}`, async ({
		office,
		page,
	}, testInfo) => {
		const { token } = await office.bootstrap(false);
		// Real RPC fixture: the initial credential is never presented as a receipt.
		// The UI must rotate this actual AI member to produce the scanned secret.
		const provision = await office.rpc(
			"SaveMember",
			{
				member: {
					name: "Sample receipt contrast agent",
					kind: "agent",
					role: "member",
					status: "active",
				},
			},
			token,
		);
		expect(provision.ok(), "Actual AI provisioning succeeds").toBeTruthy();
		const member = (await provision.json()).member as { id: string };
		expect(
			Boolean(member.id),
			"Provisioning returns an actual member identity",
		).toBe(true);
		await page.addInitScript(
			(value) => sessionStorage.setItem("office-office-session", value),
			token,
		);
		await page.goto("/settings");
		await page.getByLabel("Color theme", { exact: true }).selectOption(theme);
		await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
		const rotate = page.getByRole("button", {
			name: "Rotate key",
			exact: true,
		});
		await expect(rotate).toHaveCount(1);
		const rotated = page.waitForResponse(
			(response) =>
				response.url().endsWith("/RotateAgentKey") &&
				response.request().method() === "POST",
		);
		await rotate.click();
		expect(
			(await rotated).ok(),
			"UI rotation receives the actual server receipt",
		).toBeTruthy();
		const receipt = page.getByRole("dialog", {
			name: "Copy your new key",
			exact: true,
		});
		await expect(receipt).toBeVisible();
		const copy = receipt.getByRole("button", { name: "Copy key", exact: true });
		await expect(copy).toBeEnabled();
		// Establish keyboard modality and reach the actual copy control.
		await page.keyboard.press("Tab");
		for (let step = 0; step < 5; step++) {
			if (await copy.evaluate((node) => node === document.activeElement)) break;
			await page.keyboard.press("Tab");
		}
		await expect(copy).toBeFocused();
		// Inspect the settled receipt, after its real entrance transition finishes.
		await expect
			.poll(() =>
				receipt.evaluate((dialog) =>
					dialog
						.getAnimations({ subtree: true })
						.every((animation) => animation.playState === "finished"),
				),
			)
			.toBe(true);
		await page.evaluate(async () => {
			await document.fonts.ready;
			await new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			);
		});
		const styles = await copy.evaluate((node) => {
			const style = getComputedStyle(node);
			return {
				background: style.backgroundColor,
				foreground: style.color,
				secondary: style.getPropertyValue("--color-secondary"),
				secondaryContent: style.getPropertyValue("--color-secondary-content"),
				buttonColor: style.getPropertyValue("--btn-color"),
				buttonForeground: style.getPropertyValue("--btn-fg"),
				focusVisible: node.matches(":focus-visible"),
			};
		});
		await testInfo.attach("copy-button-colors.json", {
			body: JSON.stringify(styles, null, 2),
			contentType: "application/json",
		});
		expect(
			styles.focusVisible,
			"Copy control has actual keyboard focus styling",
		).toBe(true);
		const results = await new AxeBuilder({ page })
			.include("dialog[open]")
			.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
			.analyze();
		const secret = await receipt.locator("code").innerText();
		expect(Boolean(secret), "Actual one-time credential is present").toBe(true);
		// Failure snippets can contain the real test key. Keep it out of JSON artifacts.
		const redact = (value: unknown) =>
			JSON.stringify(value, null, 2).replaceAll(
				secret,
				"[redacted isolated test key]",
			);
		await testInfo.attach("key-receipt-axe.json", {
			body: redact({
				theme,
				engine: results.testEngine,
				violations: results.violations,
				incomplete: results.incomplete,
			}),
			contentType: "application/json",
		});
		const compact = results.violations.map(({ id, nodes }) => ({
			id,
			nodes: nodes.map(({ target, any, all, none }) => ({
				target,
				checks: [...any, ...all, ...none].map(({ id, data }) => ({ id, data })),
			})),
		}));
		expect
			.soft(
				redact(compact),
				"Receipt WCAG violations; inspect redacted axe attachment",
			)
			.toBe("[]");
		expect
			.soft(
				results.incomplete.map(({ id, nodes }) => ({
					id,
					targets: nodes.map(({ target }) => target),
				})),
				"Receipt needs-review results are separate from passes",
			)
			.toEqual([]);
		await receipt.getByRole("button", { name: "Done", exact: true }).click();
		await expect(receipt).toHaveCount(0);
	});
}
