import vue from "@vitejs/plugin-vue";
import { crust } from "crust/vite";
import { defineConfig } from "vite";

export default defineConfig({
	server: {
		port: 5173,
		strictPort: true,
	},
	plugins: [vue(), crust()],
	build: {
		outDir: "dist/web",
		emptyOutDir: true,
	},
});
