/**
 * The three feature plugins this release declares: `pty`, `preview` and `browser`, each a real
 * plugin now, and the sections that opt them in.
 *
 * One named factory, so the naming, the gating and the shape of each registration live in one file a
 * feature lane can replace without touching the runtime: `runtime-plugins.ts` only spreads what this
 * answers, and a name that resolves to nothing never reaches the bridge, because every definition
 * here exists or is not returned. `preview` carries the config's default size; its own commands are
 * the real panel, whose platform half answers `not-implemented` naming what it waits on where a
 * platform has no embedded preview, honest at the wire, and it keeps the documented capability
 * action a real command name.
 *
 * Each definition is deferred: a page that never opens a terminal, a preview panel or an embedded
 * browser page pays no module read and no adapter construction at launch. The section still decides
 * whether the name exists, which is what a grant and a "plugin not registered" error both read.
 */
import type { BrowserConfig, PreviewConfig, PtyConfig } from "@/config";
import type { PluginDefinition } from "@/plugins/define";
import { lazyPlugin } from "@/plugins/lazy.ts";

/** The config sections that opt a feature in. Each is optional; only `pty` gates registration. */
export interface FeatureSections {
	pty?: PtyConfig;
	preview?: PreviewConfig;
	browser?: BrowserConfig;
}

/**
 * The plugin set these sections ask for. An absent `pty` answers no pty definition at all: a
 * page-reachable terminal is command execution, so it exists only because the app declared the
 * section, never because a plugin list mentioned its name. `preview` and `browser` are registered
 * either way, a panel is layout and an embedded page is bounded by its origin list, so neither
 * executes anything on its own.
 *
 * The Windows pty backend is read on the first pty call, so a macOS or Linux launch never loads the
 * ConPTY unit's source. `os` is captured now so the wiring is testable off Windows.
 */
export function featurePlugins(
	sections: FeatureSections,
	os: string = process.platform,
): PluginDefinition[] {
	const plugins: PluginDefinition[] = [];
	if (sections.pty !== undefined) {
		const pty = sections.pty;
		plugins.push(
			lazyPlugin("pty", () => {
				const { createPtyPlugin } =
					require("./plugins/pty.ts") as typeof import("./plugins/pty.ts");
				const backend =
					os === "win32"
						? (
								require("./platform/windows/pty-conpty.ts") as typeof import("./platform/windows/pty-conpty.ts")
							).windowsPtyBackend()
						: undefined;
				return createPtyPlugin(pty, os, backend);
			}),
		);
	}
	// With no `preview` section the panel opens at its own default size; the scope it reads comes
	// from the runtime's `fs.scope` instance, resolved per call inside the plugin.
	plugins.push(
		lazyPlugin("preview", () => {
			const { createPreviewPlugin } =
				require("./plugins/preview.ts") as typeof import("./plugins/preview.ts");
			return createPreviewPlugin({
				width: sections.preview?.width,
				height: sections.preview?.height,
			});
		}),
	);
	// With no `browser` section this still registers and allows no origin: the plugin reads
	// `origins` and refuses every load rather than loading by default. Each platform gets its own
	// native surface, WKWebView, WebView2, WebKitGTK, and a platform with none keeps the typed
	// `not-implemented` inside the same plugin.
	plugins.push(
		lazyPlugin("browser", () => {
			const { createBrowserPlugin } =
				require("./plugins/browser.ts") as typeof import("./plugins/browser.ts");
			if (process.platform === "darwin") {
				const { darwinBrowserAdapter } =
					require("./platform/darwin/browser.ts") as typeof import("./platform/darwin/browser.ts");
				return createBrowserPlugin(sections.browser, darwinBrowserAdapter());
			}
			if (process.platform === "win32") {
				const { windowsBrowserAdapter } =
					require("./platform/windows/browser.ts") as typeof import("./platform/windows/browser.ts");
				return createBrowserPlugin(sections.browser, windowsBrowserAdapter());
			}
			if (process.platform === "linux") {
				const { linuxBrowserAdapter } =
					require("./platform/linux/browser.ts") as typeof import("./platform/linux/browser.ts");
				return createBrowserPlugin(sections.browser, linuxBrowserAdapter());
			}
			return createBrowserPlugin(sections.browser);
		}),
	);
	return plugins;
}
