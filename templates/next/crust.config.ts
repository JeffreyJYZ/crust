import type { CrustConfig } from "crust";

export default {
	app: {
		id: "app.crust.{{package}}",
		name: "{{name_text}}",
		version: "0.1.0",
	},
	dev: {
		url: "http://localhost:3000",
		beforeDevCommand: "bun --bun ./node_modules/.bin/next dev -p 3000",
	},
	windows: [
		{
			label: "main",
			url: "/",
			width: 1100,
			height: 760,
			title: "{{name_text}}",
		},
	],
	// Capabilities deny by default: this grant lets the main window call only
	// app:greet. A new page command needs its action added here (or the broad
	// app:invoke alias while sketching).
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
		assets: "out",
		beforeBuildCommand: "bun --bun ./node_modules/.bin/next build",
	},
} satisfies CrustConfig;
