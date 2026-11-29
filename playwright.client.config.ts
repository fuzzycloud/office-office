import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./apps/web/tests",
	testMatch: [
		"client.spec.ts",
		"project-search.spec.ts",
		"attention-search.spec.ts",
		"record-search.spec.ts",
		"report-client.spec.ts",
	],
	fullyParallel: true,
	workers: 1,
	forbidOnly: !!process.env.CI,
	reporter: "list",
});
