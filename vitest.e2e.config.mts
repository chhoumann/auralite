import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["tests/e2e/**/*.test.ts"],
		// Let the runner cancel slow Obsidian sessions.
		testTimeout: 0,
	},
});
