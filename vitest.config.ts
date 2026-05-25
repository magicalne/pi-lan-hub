import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	plugins: [tsconfigPaths()],
	resolve: {
		alias: {
			"@oh-my-pi/pi-coding-agent/config/settings": resolve(rootDir, "tests/stubs/omp-settings.ts"),
			"@oh-my-pi/pi-coding-agent/session/session-manager": resolve(rootDir, "tests/stubs/omp-session-manager.ts"),
		},
	},
	test: {
		environment: "node",
		globals: true,
		testTimeout: 30_000,
		hookTimeout: 30_000,
	},
});
