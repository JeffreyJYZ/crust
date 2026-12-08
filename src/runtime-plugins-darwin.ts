/**
 * The darwin arm of `nativePlugins`: AppKit's adapted core set plus every native plugin whose
 * adapter this platform provides. Split from `runtime-plugins.ts` at the 200-line cap.
 *
 * Every plugin module is imported at the point its plugin is built, never through the barrel, so
 * a namespace this launch does not register is never loaded, and the platform modules load
 * together instead of one await at a time. Nothing here is deferred past this function: the
 * bridge snapshots its handler table when the window is created, and every plugin below is
 * registered before `nativePlugins` returns, which is before that snapshot. The two adapters
 * whose unit compiles at construction are the exception, and only their native unit waits.
 */

import type { DarwinPlatform } from "@/platform/darwin";
import { crashRecordPath } from "@/platform/darwin/crash-record";
import type { PluginDefinition } from "@/plugins/define";
import type { ScopeCheck } from "@/plugins/fs-scope-in-force";
import { startCrashPart } from "@/runtime-crash-start";
import type { DataPlugins } from "@/runtime-data-plugins.ts";
import { darwinI18n } from "@/runtime-i18n-scope.ts";
import { darwinWebviews, installTestingAdapter } from "@/runtime-testing.ts";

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
}

/**
 * An adapter built on first command. `darwinNavigationAdapter` and `darwinFindAdapter` compile
 * their TinyCC unit in a default argument, and a page that never asks for navigation or find
 * pays that compile for nothing; both plugin factories only store the adapter, so the unit can
 * wait for the first call that reads it. The Proxy forwards optional members exactly as the real
 * adapter has them, which a hand-written stub cannot do without loading it.
 */
function lazyAdapter<T extends object>(make: () => T): T {
	let real: T | undefined;
	const load = (): T => (real ??= make());
	return new Proxy({} as T, {
		get: (_target, key) => {
			const adapter = load();
			const value = Reflect.get(adapter, key);
			return typeof value === "function" ? value.bind(adapter) : value;
		},
	});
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
	// Independent modules, so they load together: seventeen sequential awaits spent their
	// latency one after another.
	const [
		darwin,
		notifications,
		statusBar,
		clipboard,
		opener,
		osInfo,
		shortcuts,
		screen,
		theme,
		dock,
		power,
		accessibility,
		navigation,
		find,
		downloads,
		crash,
		locale,
	] = await Promise.all([
		import("@/platform/darwin"),
		import("@/platform/darwin/notifications"),
		import("@/platform/darwin/status-bar"),
		import("@/platform/darwin/clipboard"),
		import("@/platform/darwin/opener"),
		import("@/platform/darwin/os-info"),
		import("@/platform/darwin/shortcuts"),
		import("@/platform/darwin/screen"),
		import("@/platform/darwin/theme"),
		import("@/platform/darwin/dock"),
		import("@/platform/darwin/power"),
		import("@/platform/darwin/accessibility"),
		import("@/platform/darwin/navigation"),
		import("@/platform/darwin/find"),
		import("@/platform/darwin/downloads"),
		import("@/platform/darwin/crash"),
		import("@/platform/darwin/locale"),
	]);
	const { startCrashGuard } = await import("@/runtime-crash-guard");
	const { darwinNetworkPlugin } = await import("@/runtime-network");
	const windowAdapter = darwin.darwinWindowAdapter(platform);
	const webviewFor = darwinWebviews(platform);
	await installTestingAdapter(webviewFor);
	const crashNative = {
		arm: (recordPath: string) => crash.armCrashHandlers(recordPath),
		disarm: () => crash.disarmCrashHandlers(),
	};
	const crashPart = startCrashPart({
		root: appRoot,
		record: crashRecordPath(appRoot),
		start: (input) => startCrashGuard(input),
		native: crashNative,
	});
	const guard = crashPart.guard;
	const { createDialogPlugin } = await import("@/plugins/dialog");
	const { createTrayPlugin } = await import("@/plugins/tray");
	const { createNotificationPlugin } = await import("@/plugins/notification");
	const adaptedCore = core.map(scoped).map((plugin) => {
		switch (plugin.name) {
			case "dialog":
				return createDialogPlugin(darwin.darwinDialogAdapter());
			case "tray":
				return createTrayPlugin(statusBar.createStatusBar());
			case "notification":
				return createNotificationPlugin(notifications.darwinNotificationAdapter());
			default:
				return plugin;
		}
	});

	const { createWindowPlugin } = await import("@/plugins/window");
	const { createClipboardPlugin } = await import("@/plugins/clipboard");
	const { createOpenerPlugin } = await import("@/plugins/opener");
	const { createOsPlugin } = await import("@/plugins/os");
	const { createShortcutsPlugin } = await import("@/plugins/shortcuts");
	const { createWindowStatePlugin } = await import("@/plugins/window-persist");
	const { createPositionerPlugin } = await import("@/plugins/positioner");
	const { createScreenPlugin } = await import("@/plugins/screen");
	const { createMenuPlugin } = await import("@/plugins/menu");
	const { createThemePlugin } = await import("@/plugins/theme");
	const { createDockPlugin } = await import("@/plugins/dock");
	const { createPowerPlugin } = await import("@/plugins/power");
	const { createAccessibilityPlugin } = await import("@/plugins/accessibility");
	const { createNavigationPlugin } = await import("@/plugins/navigation");
	const { createFindInPagePlugin } = await import("@/plugins/findinpage");
	const { createDownloadsPlugin } = await import("@/plugins/downloads");
	const { createCrashReporterPlugin } = await import("@/plugins/crash-reporter");
	const { deepLink } = await import("@/plugins/deep-link");

	return [
		...adaptedCore,
		createWindowPlugin(windowAdapter),
		createClipboardPlugin(clipboard.darwinClipboardAdapter()),
		createOpenerPlugin(opener.darwinOpenerAdapter()),
		createOsPlugin(osInfo.darwinOsAdapter()),
		createShortcutsPlugin(shortcuts.darwinShortcutsAdapter()),
		// A dev restart reads the frame back; the work areas keep a frame from a gone monitor off screen.
		createWindowStatePlugin({
			native: windowAdapter,
			app: appId,
			root: appRoot,
			workAreas: screen.windowWorkAreas,
		}),
		createPositionerPlugin({ native: windowAdapter, screen: screen.mainScreenFrame }),
		createScreenPlugin({ adapter: { list: screen.listScreens }, requires: "NSScreen screens" }),
		createMenuPlugin(darwin.darwinMenuAdapter()),
		createThemePlugin(theme.darwinThemeAdapter()),
		createDockPlugin(dock.darwinDockAdapter()),
		createPowerPlugin(power.darwinPowerAdapter()),
		createAccessibilityPlugin(accessibility.darwinAccessibilityAdapter()),
		createNavigationPlugin(lazyAdapter(() => navigation.darwinNavigationAdapter(webviewFor))),
		createFindInPagePlugin(lazyAdapter(() => find.darwinFindAdapter(webviewFor))),
		createDownloadsPlugin(downloads.darwinDownloadsAdapter({ webview: webviewFor }), {
			app: appId,
		}),
		darwinNetworkPlugin({ configuration: darwin.webviewConfiguration }),
		createCrashReporterPlugin({ root: appRoot, guard, native: crashNative }),
		darwinI18n(fsScope, locale.darwinLocaleAdapter()),
		keychainPlugin,
		deepLink.plugin,
		data.store,
		data.database,
		data.stronghold,
		shellPlugin,
		sidecarPlugin,
		...updaterPlugins,
		...features,
	];
}
