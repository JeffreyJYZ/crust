/**
 * The darwin arm of `nativePlugins`: AppKit's window wiring, the crash handlers armed before any
 * page call, and the native set itself, which `runtime-plugins-darwin-set.ts` builds on first use.
 * Split from `runtime-plugins.ts` at the 200-line cap.
 *
 * What stays eager is the part a launch cannot defer: the window adapter and the webview resolver
 * (`window` and `deep-link` are built here), the crash handlers, which must be installed before a
 * fault rather than after one, and the testing adapter, whose install is gated by `CRUST_TEST`.
 * Everything else is a name in the lazy set, so an app that never calls `menu` or `downloads` pays
 * nothing for them.
 */

import type { DarwinPlatform } from "@/platform/darwin";
import * as crash from "@/platform/darwin/crash";
import { crashRecordPath } from "@/platform/darwin/crash-record";
import { deepLink } from "@/plugins/deep-link";
import type { PluginDefinition } from "@/plugins/define";
import type { ScopeCheck } from "@/plugins/fs-scope-in-force";
import { lazyPlugin } from "@/plugins/lazy.ts";
import type { WindowNative } from "@/plugins/window";
import { startCrashGuard } from "@/runtime-crash-guard";
import { startCrashPart } from "@/runtime-crash-start";
import type { DataPlugins } from "@/runtime-data-plugins.ts";
import { darwinWebviews, installTestingAdapter } from "@/runtime-testing.ts";
import { darwinLazyPlugins } from "./runtime-plugins-darwin-set.ts";

export interface DarwinPluginsInput {
	core: readonly PluginDefinition[];
	platform: DarwinPlatform;
	appRoot: string;
	appId: string | undefined;
	fsScope: ScopeCheck | undefined;
	scoped: (plugin: PluginDefinition) => PluginDefinition;
	features: PluginDefinition[];
	shellPlugin: PluginDefinition;
	sidecarPlugin: PluginDefinition;
	updaterPlugins: PluginDefinition[];
	keychainPlugin: PluginDefinition;
	data: DataPlugins;
	/** The platform's window adapter; a test passes a fake, a launch lets it build from `platform`. */
	windowAdapter?: WindowNative;
}

export async function darwinPlugins(input: DarwinPluginsInput): Promise<PluginDefinition[]> {
	const {
		core,
		platform,
		appRoot,
		appId,
		fsScope,
		scoped,
		features,
		shellPlugin,
		sidecarPlugin,
		updaterPlugins,
		keychainPlugin,
		data,
	} = input;
	// The window adapter is built on first use: no window needs it to open (the platform does that
	// itself), so only a page's `window.*` call or the state plugins pay for it. One instance, memoised
	// so `window`, `window-state` and `positioner` share the same native handle.
	let adapter: WindowNative | undefined = input.windowAdapter;
	const windowAdapter = (): WindowNative =>
		(adapter ??= (
			require("./platform/darwin/window-adapter.ts") as typeof import("./platform/darwin/window-adapter.ts")
		).darwinWindowAdapter(platform));
	// Eager, unlike the rest: constructing this plugin is what arms the frame memory `app.run` reads
	// after the mount when a dev restart quits. Deferred, `crust dev` would open windows and never
	// save the size the human left them at.
	const windowStatePlugin = (
		require("./plugins/window-persist.ts") as typeof import("./plugins/window-persist.ts")
	).createWindowStatePlugin({
		native: windowAdapter(),
		app: appId,
		root: appRoot,
		workAreas: (
			require("./platform/darwin/screen.ts") as typeof import("./platform/darwin/screen.ts")
		).windowWorkAreas,
	});
	const webviewFor = darwinWebviews(platform);
	await installTestingAdapter(webviewFor);
	const crashNative = {
		arm: (recordPath: string) => crash.armCrashHandlers(recordPath),
		disarm: () => crash.disarmCrashHandlers(),
	};
	const crashPart = startCrashPart({
		root: appRoot,
		record: crashRecordPath(appRoot),
		start: (options) => startCrashGuard(options),
		native: crashNative,
	});
	const adaptedCore = core.map((plugin) => scoped(plugin));
	// The lazy set carries its own copies of `dialog`, `tray` and `notification`; a core list that
	// deliberately dropped one (a test filtering `tray`) must not get it back.
	const adapted = new Set(["dialog", "tray", "notification"]);
	return [
		...adaptedCore.filter((plugin) => !adapted.has(plugin.name)),
		...darwinLazyPlugins({
			appRoot,
			appId,
			fsScope,
			guard: crashPart.guard,
			crashNative,
			webviewFor,
			windowAdapter,
		}),
		lazyPlugin("window", () =>
			(
				require("./plugins/window.ts") as typeof import("./plugins/window.ts")
			).createWindowPlugin(windowAdapter()),
		),
		windowStatePlugin,
		deepLink.plugin,
		keychainPlugin,
		data.store,
		data.database,
		data.stronghold,
		shellPlugin,
		sidecarPlugin,
		...updaterPlugins,
		...features,
	];
}
