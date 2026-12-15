import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["tests/e2e/**/*.test.ts"],
		// Allow a test to span several Obsidian CLI calls and plugin reloads.
		testTimeout: 60_000,
	},
});
