import type { CrustConfig } from "crust";

export default {
	app: {
		id: "app.crust.{{package}}",
		name: "{{name_text}}",
		version: "0.1.0",
	},
	dev: {
		url: "http://localhost:5173",
		beforeDevCommand: "bun --bun ./node_modules/.bin/vite",
	},
	windows: [
		{
			label: "main",
			url: "/",
			width: 980,
			height: 700,
			title: "{{name_text}}",
		},
	],
	security: {
		capabilities: [
			{
				name: "app",
				actions: ["app:greet"],
			},
		],
		grants: {
			main: ["app"],
		},
	},
	build: {
		assets: "dist/web",
		beforeBuildCommand: "bun --bun ./node_modules/.bin/vite build",
	},
} satisfies CrustConfig;
