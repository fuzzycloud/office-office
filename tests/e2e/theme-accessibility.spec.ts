import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page, TestInfo } from "@playwright/test";
import { themes } from "../../apps/web/src/settings/themes";
import { expect, test } from "./fixtures";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({ reducedMotion: "reduce" });

async function settled(page: Page) {
	await page.evaluate(async () => {
		await document.fonts.ready;
		await new Promise<void>((resolve) =>
			requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
		);
	});
}

async function scan(page: Page, testInfo: TestInfo, state: string) {
	await settled(page);
	// Entire document: no excludes, disabled rules or severity filtering.
	const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
	await testInfo.attach(`${state}-axe.json`, {
		body: JSON.stringify(
			{
				state,
				url: page.url(),
				tags: wcagTags,
				testEngine: results.testEngine,
				testEnvironment: results.testEnvironment,
				timestamp: results.timestamp,
				violations: results.violations,
				// Needs-review results are evidence, never silently counted as passes.
				incomplete: results.incomplete,
				passes: results.passes.map(({ id }) => id),
				inapplicable: results.inapplicable.map(({ id }) => id),
			},
			null,
			2,
		),
		contentType: "application/json",
	});
	expect
		.soft(
			results.violations.map(({ id, nodes }) => ({
				id,
				nodes: nodes.map(({ target, any, all, none }) => ({
					target,
					checks: [...any, ...all, ...none].map(({ id, data }) => ({
						id,
						data,
					})),
				})),
			})),
			`${state}: compact violations; full axe evidence is attached`,
		)
		.toEqual([]);
}

// This supplements axe, which does not prove focus visibility or control-boundary
// contrast. It measures this app's outline/border treatment on flat CSS surfaces.
// Unsupported rendering is explicitly returned as needs-review, never guessed.
async function controlRendering(control: Locator) {
	return control.evaluate((element) => {
		type RGBA = [number, number, number, number];
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = 1;
		const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
		if (!canvasContext)
			throw new Error("Canvas 2D is required for browser color normalization");
		const context: CanvasRenderingContext2D = canvasContext;
		function rgba(css: string): RGBA {
			context.clearRect(0, 0, 1, 1);
			context.fillStyle = css;
			context.fillRect(0, 0, 1, 1);
			const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
			if (
				red === undefined ||
				green === undefined ||
				blue === undefined ||
				alpha === undefined
			)
				throw new Error("Canvas did not return a complete RGBA pixel");
			return [red / 255, green / 255, blue / 255, alpha / 255];
		}
		function over(foreground: RGBA, background: RGBA): RGBA {
			const [red, green, blue, foregroundAlpha] = foreground;
			const [backgroundRed, backgroundGreen, backgroundBlue, backgroundAlpha] =
				background;
			const remainingAlpha = backgroundAlpha * (1 - foregroundAlpha);
			const alpha = foregroundAlpha + remainingAlpha;
			if (!alpha) return [0, 0, 0, 0];
			const channel = (front: number, back: number) =>
				(front * foregroundAlpha + back * remainingAlpha) / alpha;
			return [
				channel(red, backgroundRed),
				channel(green, backgroundGreen),
				channel(blue, backgroundBlue),
				alpha,
			];
		}
		function luminance([red, green, blue]: RGBA) {
			const linear = (channel: number) =>
				channel <= 0.04045
					? channel / 12.92
					: ((channel + 0.055) / 1.055) ** 2.4;
			return (
				linear(red) * 0.2126 + linear(green) * 0.7152 + linear(blue) * 0.0722
			);
		}
		function contrast(a: RGBA, b: RGBA) {
			const first = luminance(a);
			const second = luminance(b);
			return (
				(Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
			);
		}
		const ancestors: Element[] = [];
		let parent = element.parentElement;
		while (parent) {
			ancestors.unshift(parent);
			parent = parent.parentElement;
		}
		const layers = [...ancestors, element];
		const reasons: string[] = [];
		const describe = (layer: Element, style: CSSStyleDeclaration) =>
			`${layer.tagName.toLowerCase()}.${Array.from(layer.classList).join(".")} (opacity=${style.opacity})`;
		// An ancestor's group opacity/filter also affects its descendants, even
		// when a descendant paints an opaque background.
		for (const layer of layers) {
			const style = getComputedStyle(layer);
			if (Number(style.opacity) !== 1)
				reasons.push(`opacity: ${describe(layer, style)}`);
			if (style.filter !== "none" || style.mixBlendMode !== "normal")
				reasons.push(
					`filter=${style.filter}, blend=${style.mixBlendMode}: ${describe(layer, style)}`,
				);
		}
		// The nearest opaque ancestor surface hides background images/colors
		// behind it. Its own image is still painted above its background color.
		let surfaceIndex = 0;
		let opaqueSurfaceFound = false;
		for (let index = ancestors.length - 1; index >= 0; index--) {
			const layer = ancestors[index];
			if (layer && rgba(getComputedStyle(layer).backgroundColor)[3] === 1) {
				surfaceIndex = index;
				opaqueSurfaceFound = true;
				break;
			}
		}
		if (!opaqueSurfaceFound)
			reasons.push("no opaque computed ancestor background");
		let surrounding: RGBA = [0, 0, 0, 0];
		const visibleBackgroundLayers = ancestors.slice(surfaceIndex);
		for (const layer of visibleBackgroundLayers) {
			const style = getComputedStyle(layer);
			if (style.backgroundImage !== "none")
				reasons.push(
					`background-image=${style.backgroundImage}: ${describe(layer, style)}`,
				);
			surrounding = over(rgba(style.backgroundColor), surrounding);
		}
		const style = getComputedStyle(element);
		if (style.backgroundImage !== "none")
			reasons.push(
				`control background-image=${style.backgroundImage}: ${describe(element, style)}`,
			);
		const fill = over(rgba(style.backgroundColor), surrounding);
		const border = over(rgba(style.borderTopColor), fill);
		const outline = over(rgba(style.outlineColor), surrounding);
		const indicator = getComputedStyle(element, "::before");
		const indicatorPainted =
			!["none", "normal"].includes(indicator.content) &&
			indicator.display !== "none" &&
			Number.parseFloat(indicator.width) > 0 &&
			indicator.borderTopStyle === "solid" &&
			Number.parseFloat(indicator.borderTopWidth) > 0;
		if (
			indicatorPainted &&
			(Number(indicator.opacity) !== 1 || indicator.backgroundImage !== "none")
		)
			reasons.push(
				`selected ::before background-image=${indicator.backgroundImage}: ${describe(element, indicator)}`,
			);
		const bounds = element.getBoundingClientRect();
		const hit = document.elementFromPoint(
			bounds.left + bounds.width / 2,
			bounds.top + bounds.height / 2,
		);
		return {
			needsReview: [...new Set(reasons)],
			css: {
				background: style.backgroundColor,
				border: style.borderTopColor,
				borderStyle: style.borderTopStyle,
				borderWidth: style.borderTopWidth,
				outline: style.outlineColor,
				outlineStyle: style.outlineStyle,
				outlineWidth: style.outlineWidth,
				outlineOffset: style.outlineOffset,
				boxShadow: style.boxShadow,
			},
			// A visible fill or boundary can identify a control against its surroundings.
			boundaryContrast: Math.max(
				contrast(fill, surrounding),
				style.borderTopStyle !== "none" &&
					Number.parseFloat(style.borderTopWidth) > 0
					? contrast(border, surrounding)
					: 1,
			),
			borderContrast: contrast(border, surrounding),
			textContrast: contrast(over(rgba(style.color), fill), fill),
			outlineContrast: contrast(outline, surrounding),
			selectedIndicator: {
				painted: indicatorPainted,
				contrast: contrast(over(rgba(indicator.borderTopColor), fill), fill),
				color: indicator.borderTopColor,
				width: indicator.borderTopWidth,
				content: indicator.content,
			},
			focusVisible: element.matches(":focus-visible"),
			outlinePainted:
				!["none", "hidden"].includes(style.outlineStyle) &&
				Number.parseFloat(style.outlineWidth) > 0,
			centerUnobscured:
				hit === element || Boolean(hit && element.contains(hit)),
		};
	});
}

async function checkRendering(
	control: Locator,
	testInfo: TestInfo,
	state: string,
	focused: boolean,
) {
	await expect(control).toBeVisible();
	// Wait for the real transition to finish; do not override production styles.
	await expect
		.poll(
			() =>
				control.evaluate((element) => {
					let layer: Element | null = element;
					while (layer) {
						if (Number(getComputedStyle(layer).opacity) !== 1) return false;
						layer = layer.parentElement;
					}
					return true;
				}),
			{
				message: `${state}: visible control ancestors finish their opacity transition`,
				timeout: 5_000,
			},
		)
		.toBe(true);
	const rendering = await controlRendering(control);
	await testInfo.attach(`${state}-rendering.json`, {
		body: JSON.stringify(rendering, null, 2),
		contentType: "application/json",
	});
	// These representative modal controls have flat, opaque surfaces. An
	// unexpected unsupported rendering must fail classification, not skip green.
	expect
		.soft(
			rendering.needsReview,
			`${state}: flat modal contrast checks must be classifiable`,
		)
		.toEqual([]);
	if (rendering.needsReview.length) {
		await testInfo.attach(`${state}-manual-review.txt`, {
			body: `Computed-style contrast was not classified: ${rendering.needsReview.join(", ")}. Inspect screenshot; this is not a passing contrast result.`,
			contentType: "text/plain",
		});
	} else {
		expect
			.soft(
				rendering.boundaryContrast,
				`${state}: input boundary/fill against surrounding surface, WCAG 1.4.11`,
			)
			.toBeGreaterThanOrEqual(3);
		if (focused)
			expect
				.soft(
					rendering.outlineContrast,
					`${state}: app outline against adjacent surface, WCAG 1.4.11`,
				)
				.toBeGreaterThanOrEqual(3);
	}
	if (focused) {
		expect
			.soft(
				rendering.focusVisible,
				`${state}: actual keyboard focus-visible state`,
			)
			.toBe(true);
		expect
			.soft(
				rendering.outlinePainted,
				`${state}: this app's outline focus treatment is painted`,
			)
			.toBe(true);
		expect
			.soft(
				rendering.centerUnobscured,
				`${state}: focused control center is not obscured`,
			)
			.toBe(true);
	}
}

async function enter(page: Page, token: string, theme: string) {
	await page.addInitScript(
		(value) => sessionStorage.setItem("office-office-session", value),
		token,
	);
	await page.goto("/settings");
	const picker = page.getByLabel("Color theme", { exact: true });
	await expect(picker).toBeVisible();
	const options = await picker
		.locator("option")
		.evaluateAll((nodes) =>
			nodes.map((node) => (node as HTMLOptionElement).value),
		);
	expect(options).toEqual([...themes]);
	expect(options).toHaveLength(35);
	await picker.selectOption(theme);
	await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

for (const theme of themes) {
	test(`WCAG themed dialog and selected controls: ${theme}`, async ({
		office,
		page,
	}, testInfo) => {
		// One axe scan/theme; state/color checks are cheap DOM reads.
		test.setTimeout(60_000);
		const { token } = await office.bootstrap(true);
		await enter(page, token, theme);
		await page.goto("/social");
		const all = page.getByRole("tab", { name: /^all$/i });
		const draft = page.getByRole("tab", { name: /^draft$/i });
		await all.focus();
		await page.keyboard.press("ArrowRight");
		await expect(draft).toBeFocused();
		await expect(draft).toHaveAttribute("aria-selected", "true");
		await expect(all).toHaveAttribute("tabindex", "-1");
		await settled(page);
		// Existing .tabs-border paints a ::before border-top selected indicator.
		const selected = await controlRendering(draft);
		const unselected = await controlRendering(all);
		await testInfo.attach("unselected-tab-rendering.json", {
			body: JSON.stringify(unselected, null, 2),
			contentType: "application/json",
		});
		expect.soft(selected.needsReview).toEqual([]);
		expect.soft(unselected.needsReview).toEqual([]);
		expect
			.soft(selected.textContrast, "Selected tab text")
			.toBeGreaterThanOrEqual(4.5);
		expect
			.soft(unselected.textContrast, "Enabled unselected tab text")
			.toBeGreaterThanOrEqual(4.5);
		expect
			.soft(selected.outlineContrast, "Keyboard tab focus")
			.toBeGreaterThanOrEqual(3);
		await testInfo.attach("selected-tab-rendering.json", {
			body: JSON.stringify(selected, null, 2),
			contentType: "application/json",
		});
		expect
			.soft(
				selected.selectedIndicator.painted,
				"Selected tab has its actual painted underline",
			)
			.toBe(true);
		if (!selected.needsReview.length)
			expect
				.soft(
					selected.selectedIndicator.contrast,
					"Selected underline against tab fill, WCAG 1.4.11",
				)
				.toBeGreaterThanOrEqual(3);
		else
			await testInfo.attach("selected-tab-manual-review.txt", {
				body: selected.needsReview.join(", "),
				contentType: "text/plain",
			});

		await page.goto("/customers");
		await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
		const opener = page.getByRole("button", {
			name: "Add customer",
			exact: true,
		});
		await opener.focus();
		await page.keyboard.press("Enter");
		const dialog = page.getByRole("dialog", {
			name: "Add customer",
			exact: true,
		});
		const name = dialog.getByLabel("Contact name", { exact: true });
		await page.keyboard.press("Tab");
		await expect(name).toBeFocused();
		await settled(page);
		await checkRendering(name, testInfo, "dialog-keyboard-focus", true);
		await page.keyboard.press("Tab");
		await expect(dialog.getByLabel("Company", { exact: true })).toBeFocused();
		await checkRendering(name, testInfo, "dialog-unfocused-control", false);
		await dialog
			.getByLabel("Company", { exact: true })
			.fill("Sample retained accessibility context");
		await dialog
			.getByRole("button", { name: "Add customer", exact: true })
			.click();
		await expect(name).toHaveAttribute("aria-invalid", "true");
		await expect(name).toHaveAccessibleDescription("Add a name.");
		await expect(name).toBeFocused();
		await checkRendering(name, testInfo, "dialog-validation-error", false);
		await scan(page, testInfo, "dialog-validation-error");
		await page.keyboard.press("Escape");
		await expect(dialog).toHaveCount(0);
		await expect(opener).toBeFocused();
	});
}

const representativePages = [
	["Settings", "/settings"],
	["Home", "/"],
	["Customers", "/customers"],
	["Social", "/social"],
	["Projects", "/projects"],
	["Team", "/team"],
	["Reports", "/reports"],
	["Files", "/files"],
	["Notifications", "/notifications"],
	["Activity", "/notifications?scope=activity"],
	["Roles", "/roles"],
] as const;

for (const theme of ["light", "dark"]) {
	test(`Representative non-GitHub pages WCAG: ${theme}`, async ({
		office,
		page,
	}, testInfo) => {
		test.setTimeout(150_000);
		const { token } = await office.bootstrap(true);
		await enter(page, token, theme);
		for (const [label, path] of representativePages) {
			await test.step(label, async () => {
				await page.goto(path);
				await expect(
					page.getByRole("button", { name: /^Account menu: / }),
				).toBeVisible();
				await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
				await expect(page.getByRole("main")).toBeVisible();
				await expect(
					page.getByRole("status").filter({ hasText: /loading/i }),
				).toHaveCount(0);
				if (label === "Activity")
					await expect(
						page.getByRole("region", {
							name: "Office activity history",
							exact: true,
						}),
					).toBeVisible();
				await scan(page, testInfo, label.toLowerCase());
			});
		}
	});

	test(`Real pending disabled controls retain semantics: ${theme}`, async ({
		office,
		page,
	}) => {
		const { token } = await office.bootstrap(false);
		await enter(page, token, theme);
		await page.goto("/customers");
		const opener = page.getByRole("button", {
			name: "Add customer",
			exact: true,
		});
		await opener.click();
		const dialog = page.getByRole("dialog", {
			name: "Add customer",
			exact: true,
		});
		const name = dialog.getByLabel("Contact name", { exact: true });
		let release: () => void = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route(
			"**/office.v1.OfficeService/SaveCustomer",
			async (route) => {
				const response = await route.fetch();
				expect(response.ok()).toBeTruthy();
				await held;
				await route.fulfill({ response });
			},
			{ times: 1 },
		);
		try {
			await name.fill(`Sample ${theme} accessibility customer`);
			await dialog
				.getByLabel("Company", { exact: true })
				.fill("Sample accessibility company");
			await dialog
				.getByRole("button", { name: "Add customer", exact: true })
				.click();
			await expect(dialog).toHaveAttribute("aria-busy", "true");
			await expect(name).toHaveValue(`Sample ${theme} accessibility customer`);
			await expect(
				dialog.getByRole("button", { name: "Add customer", exact: true }),
			).toBeDisabled();
			await expect(
				dialog.getByRole("button", { name: "Close dialog", exact: true }),
			).toBeDisabled();
			await expect(
				dialog.getByRole("button", { name: "Cancel", exact: true }),
			).toBeDisabled();
			await page.keyboard.press("Escape");
			await expect(dialog).toBeVisible();
			// Native inactive controls are exempt from contrast thresholds.
		} finally {
			release();
		}
		await expect(dialog).toHaveCount(0);
		// Successful creation selects the receipt record; cancellation restores its opener.
		await expect(
			page.getByRole("article", {
				name: "Sample accessibility company",
				exact: true,
			}),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Close customer details", exact: true }),
		).toBeFocused();
		const saved = await (await office.rpc("GetWorkspace", {}, token)).json();
		expect(saved.customers).toHaveLength(1);
		expect(saved.customers[0].name).toBe(
			`Sample ${theme} accessibility customer`,
		);
	});
}
