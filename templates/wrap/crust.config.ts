import type { CrustConfig } from "crust";

export default {
	app: {
		id: "app.crust.{{package}}",
		name: "{{name_text}}",
		version: "0.1.0"{{icon_line}},
	},
	windows: [
		{
			label: "main",
			url: "/",
			width: 1100,
			height: 720,
			title: "{{name_text}}",
		},
	],
	browser: {
		origins: ["{{origin}}"]{{browser_tail}},
	},
	// Capabilities deny by default: grants are derived from public/*.js at
	// scaffold time. A new page command needs its action added here (or the
	// broad app:invoke alias while sketching).
	security: {
		capabilities: [
{{capabilities}}
		],
		grants: {
			main: [{{grant_names}}],
		},
	},
} satisfies CrustConfig;
