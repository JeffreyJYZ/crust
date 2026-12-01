import type { CrustConfig } from "crust";

/**
 * Two windows, one page. Each entry opens the same `index.html` with the label it
 * was created under in the query string, because `crust:window` has no command
 * that answers "which window am I" — see the README's gaps section. `scout` is
 * declared in `security.grants`, not here, so the page can create it at runtime
 * without a duplicate at startup.
 */
export default {
	app: { id: "land.jyz.multi-window", name: "Multi-window", version: "0.1.0" },
	windows: [
		{
			label: "main",
			url: "/?window=main",
			width: 760,
			height: 520,
			title: "Multi-window — main",
		},
		{
			label: "inspector",
			url: "/?window=inspector",
			width: 420,
			height: 300,
			title: "Multi-window — inspector",
		},
	],
	security: {
		capabilities: [
			{ name: "windows", actions: ["window:*"] },
			{ name: "reporting", actions: ["app:report", "app:ready"] },
			{
				name: "view",
				actions: ["window:list", "window:getPosition", "window:getSize", "window:setSize"],
			},
			{ name: "ready", actions: ["app:ready"] },
		],
		grants: {
			main: ["windows", "reporting"],
			inspector: ["view", "ready"],
			// Declared here, not in `windows`: an entry there opens `scout` at startup and makes
			// the page's create a duplicate. `view` is a strict subset of `main`'s `windows`.
			scout: ["view", "ready"],
		},
	},
} satisfies CrustConfig;
