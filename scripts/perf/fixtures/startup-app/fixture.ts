import type { CrustConfig } from "crust";

/**
 * The shape both startup arms share: the smallest app that still takes the whole
 * runtime path, config load, crash guard, plugin mount, bridge, window and page.
 */
export const fixtureApp = {
	app: {
		id: "land.jyz.startup-app-arm",
		name: "Startup app arm",
		version: "0.1.0",
		activate: "never",
	},
	windows: [{ label: "main", url: "/", width: 240, height: 160, title: "Startup app arm" }],
	singleInstance: { id: "land.jyz.startup-app-arm.probe" },
} satisfies CrustConfig;
