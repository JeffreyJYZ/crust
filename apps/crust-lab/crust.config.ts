import type { CrustConfig } from "crust";

export default {
	app: {
		id: "land.jyz.crust-lab",
		name: "Crust Lab",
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
			width: 760,
			height: 620,
			minWidth: 680,
			minHeight: 560,
			title: "Crust Lab",
			material: "none",
		},
	],
	security: {
		capabilities: [
			{
				name: "app",
				actions: ["app:greet"],
			},
			{
				name: "fs",
				actions: ["fs:*"],
			},
			{
				name: "shell",
				actions: ["shell:*"],
			},
			{
				name: "dialog",
				actions: ["dialog:*"],
			},
			{
				name: "opener",
				actions: ["opener:*"],
			},
		],
		grants: {
			main: ["app", "fs", "shell", "dialog", "opener"],
		},
	},
	fs: {
		scope: ["/Users/jyz"],
	},
	shell: {
		allow: ["crust", "bun", "cp"],
		cwdRoot: "/Users/jyz/dev",
	},
	build: {
		assets: "dist/web",
		beforeBuildCommand: "bun --bun ./node_modules/.bin/vite build",
	},
} satisfies CrustConfig;