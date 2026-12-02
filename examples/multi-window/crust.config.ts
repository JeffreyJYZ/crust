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
			// The narrow form of the cross-window grant: `main` drives the other windows, so it
			// holds `window:manage` plus the commands it actually calls. `window:*` would cover
			// the same thing and hide which permission is doing the work.
			{
				name: "windows",
				actions: [
					"window:manage",
					"window:create",
					"window:close",
					"window:list",
					"window:getPosition",
					"window:getSize",
					"window:setPosition",
					"window:setSize",
				],
			},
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
			// `view` deliberately omits `window:manage`: this window resizes itself and may not
			// touch another, so a bug that aimed it at `main` would be refused rather than obeyed.
			scout: ["view", "ready"],
		},
	},
} satisfies CrustConfig;
