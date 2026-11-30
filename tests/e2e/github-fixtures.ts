import { test as base, expect } from "./fixtures";
import { createGitHubProvider, type GitHubProvider } from "./github-provider";

export const test = base.extend<{ github: GitHubProvider }>({
	// biome-ignore lint/correctness/noEmptyPattern: Playwright requires fixture destructuring.
	github: async ({}, use) => {
		const provider = await createGitHubProvider();
		try {
			await use(provider);
		} finally {
			await provider.close();
		}
	},
	serverEnvironment: async ({ github }, use) => use(github.environment),
});
export { expect };
