import { svelte } from "@sveltejs/vite-plugin-svelte";
import { crust } from "crust/vite";
import { defineConfig } from "vite";

export default defineConfig({
	server: {
		port: 5173,
		strictPort: true,
	},
	plugins: [svelte(), crust()],
	build: {
		outDir: "dist/web",
		emptyOutDir: true,
	},
});
