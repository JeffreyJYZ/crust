import type { CrustConfig } from "crust";

/**
 * The visible 60 Hz probe, built only for the owner-approved fronted run:
 *   bun run src/cli/index.ts build --dir examples/perf-probe --config crust.visible.config.ts
 *
 * It is a separate file rather than an environment switch because the build evaluates the config in a
 * child process whose environment is not guaranteed, and because a baked window must be auditable:
 * this file is the whole difference from `crust.config.ts`. Same plugin, same capabilities, same
 * assets; only the window, its page and the activation override differ.
 */
export default {
	app: {
		id: "land.jyz.perfprobe.visible",
		name: "Perf probe visible",
		version: "0.1.0",
		activate: "always",
	},
	windows: [
		{
			label: "main",
			url: "/?w=1800&h=1200",
			width: 900,
			height: 600,
			title: "Scene visible probe",
		},
	],
	// A dedicated assets root whose `index.html` is the scene page at the document root, the one path
	// proven to reach the bridge. The scene files are copied from `public/scene` at build time so there
	// is one source of truth for them.
	build: {
		assets: "dist/visible",
		beforeBuildCommand:
			"mkdir -p dist/visible && cp public/scene/* dist/visible/ && mv -f dist/visible/frame.html dist/visible/index.html",
	},
	logging: { console: true },
	security: {
		capabilities: [
			{ name: "perf", actions: ["perf:*"] },
			{ name: "window", actions: ["window:*"] },
		],
		grants: { main: ["perf", "window"] },
	},
} satisfies CrustConfig;
