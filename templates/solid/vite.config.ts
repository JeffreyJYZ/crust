import solid from "@solidjs/vite-plugin";
import { crust } from "crust/vite";
import { defineConfig } from "vite";

export default defineConfig({
	server: {
		port: 5173,
		strictPort: true,
	},
	plugins: [solid(), crust()],
	build: {
		outDir: "dist/web",
		emptyOutDir: true,
	},
});
