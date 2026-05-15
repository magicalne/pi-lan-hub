import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "tests/e2e",
	timeout: 30_000,
	use: {
		baseURL: "http://127.0.0.1:18447",
		viewport: { width: 390, height: 844 },
		headless: true,
	},
	webServer: {
		command: "bun run tests/e2e/demo-node.ts",
		url: "http://127.0.0.1:18447/api/health",
		reuseExistingServer: true,
		timeout: 120_000,
	},
});
