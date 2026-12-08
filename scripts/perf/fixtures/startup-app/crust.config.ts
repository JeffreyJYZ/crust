import type { CrustConfig } from "crust";

/**
 * The real-app startup arm's fixture: the smallest app that still takes the whole
 * runtime path, config load, crash guard, plugin mount, bridge, window and page.
 * `testing` puts its window on a Space no display shows and never activates it, so
 * the owner at the machine is not disturbed while the arm runs.
 */
export default {
	app: {
		id: "land.jyz.startup-app-arm",
		name: "Startup app arm",
		version: "0.1.0",
		activate: "never",
	},
	windows: [{ label: "main", url: "/", width: 240, height: 160, title: "Startup app arm" }],
	testing: { activation: "none", space: "own" },
	singleInstance: { id: "land.jyz.startup-app-arm.probe" },
} satisfies CrustConfig;
