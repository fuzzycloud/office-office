import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./apps/web/tests",
	testMatch: [
		"client.spec.ts",
		"project-search.spec.ts",
		"attention-search.spec.ts",
		"record-search.spec.ts",
		"report-client.spec.ts",
		"social-time.spec.ts",
		"social-client.spec.ts",
		"social-search.spec.ts",
		"auth-validation.spec.ts",
		"settings-client.spec.ts",
		"github-client.spec.ts",
	],
	fullyParallel: true,
	workers: 1,
	forbidOnly: !!process.env.CI,
	reporter: "list",
});
