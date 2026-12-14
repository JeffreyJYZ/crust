import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { crust } from "crust/vite";
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	server: {
		port: 5173,
		strictPort: true,
		// The pipeline writes .work/.out inside this project; a dev-server reload would reset the app mid-run.
		watch: { ignored: ["**/.work/**", "**/.out/**", "**/.crust/**"] },
	},
	resolve: {
		alias: {
			"@": resolve(root, "src"),
			"@vendor": resolve(root, "vendor"),
		},
	},
	plugins: [react(), tailwindcss(), crust()],
	build: {
		outDir: "dist/web",
		emptyOutDir: true,
	},
});