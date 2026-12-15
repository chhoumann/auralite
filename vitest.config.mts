import { defineConfig } from "vitest/config";

export default defineConfig({
	define: { __IS_DEV__: false },
	resolve: {
		tsconfigPaths: true,
		alias: { obsidian: "obsidian-test-kit/stub" },
	},
	test: { include: ["tests/*.test.ts"], restoreMocks: true },
});
