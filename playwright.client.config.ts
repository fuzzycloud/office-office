import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./apps/web/tests",
	testMatch: "client.spec.ts",
	fullyParallel: true,
	workers: 1,
	forbidOnly: !!process.env.CI,
	reporter: "list",
});
