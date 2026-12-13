import react from "@vitejs/plugin-react";
import { crust } from "crust/vite";
import { defineConfig } from "vite";

export default defineConfig({
	server: {
		port: 5173,
		strictPort: true,
	},
	plugins: [react(), crust()],
	build: {
		outDir: "dist/web",
		emptyOutDir: true,
	},
});
