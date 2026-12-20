import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	define: { __IS_DEV__: false },
	resolve: {
		tsconfigPaths: true,
		alias: {
			obsidian: fileURLToPath(new URL("./tests/obsidian.ts", import.meta.url)),
		},
	},
	test: { include: ["tests/*.test.ts"], restoreMocks: true },
});
