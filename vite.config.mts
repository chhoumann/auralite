import { defineConfig } from "vite";

export default defineConfig(({ mode }) => ({
	publicDir: false,
	define: { __IS_DEV__: mode === "development" },
	resolve: { tsconfigPaths: true },
	build: {
		target: "es2022",
		minify: mode === "production",
		sourcemap: mode === "development" ? "inline" : false,
		outDir: ".",
		emptyOutDir: false,
		lib: {
			entry: "src/main.ts",
			formats: ["cjs"],
			fileName: () => "main.js",
		},
		rolldownOptions: {
			// Bundle @codemirror/merge, but use Obsidian's shared editor modules.
			external: [
				"obsidian",
				"@codemirror/state",
				"@codemirror/view",
				"@codemirror/language",
				"@lezer/highlight",
			],
		},
	},
}));
