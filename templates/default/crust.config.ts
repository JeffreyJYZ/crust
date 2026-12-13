import type { CrustConfig } from "crust";

export default {
	app: {
		id: "app.crust.{{package}}",
		name: "{{name_text}}",
		version: "0.1.0",
	},
	windows: [
		{
			label: "main",
			url: "/",
			width: 900,
			height: 640,
			title: "{{name_text}}",
		},
	],
	// Capabilities deny by default; the grant names the one command the page calls.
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
} satisfies CrustConfig;
