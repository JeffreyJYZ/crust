/**
 * The darwin native set, built on first use. Every entry here used to be constructed before the
 * window existed, including namespaces a given app never calls: `menu`, `downloads`, `theme`, `dock`
 * and the rest cost CPU at launch for a page that never asks. `lazyPlugin` keeps the name and the
 * command surface and moves the module read and adapter construction to the first call that needs
 * the namespace.
 *
 * What is not here is deliberate: `window` is built by the caller because the runtime opens windows
 * through it, `deep-link` stays eager so a URL that launched the app is not missed, and the crash
 * handlers are armed in `runtime-plugins-darwin.ts` before any of this can run.
 *
 * Modules are read with `require`, Bun's synchronous loader, because a lazy plugin must answer a
 * handler in the same turn it is called; an async build would turn a plain return into a promise.
 */
import type { WindowNative } from "@/plugins/window";
import type { WebviewFor } from "./platform/darwin/webview-target";
import type { CrashNative } from "./plugins/crash-reporter-types";
import type { PluginDefinition } from "./plugins/define";
import type { ScopeCheck } from "./plugins/fs-scope-in-force";
import { lazyPlugin } from "./plugins/lazy";
import type { GuardHandle } from "./runtime-crash-start";

export interface DarwinSetInput {
	appRoot: string;
	appId: string | undefined;
	fsScope: ScopeCheck | undefined;
	guard: GuardHandle | undefined;
	crashNative: CrashNative;
	webviewFor: WebviewFor;
	/** Built once on the first `window.*` call or state plugin, never at launch. */
	windowAdapter: () => WindowNative;
}

export function darwinLazyPlugins(input: DarwinSetInput): PluginDefinition[] {
	const { appRoot, appId, fsScope, guard, crashNative, webviewFor, windowAdapter } = input;
	return [
		lazyPlugin("dialog", () => {
			const { createDialogPlugin } =
				require("./plugins/dialog.ts") as typeof import("./plugins/dialog.ts");
			const { darwinDialogAdapter } =
				require("./platform/darwin/dialog.ts") as typeof import("./platform/darwin/dialog.ts");
			return createDialogPlugin(darwinDialogAdapter());
		}),
		lazyPlugin("tray", () => {
			const { createTrayPlugin } =
				require("./plugins/tray.ts") as typeof import("./plugins/tray.ts");
			const { createStatusBar } =
				require("./platform/darwin/status-bar.ts") as typeof import("./platform/darwin/status-bar.ts");
			return createTrayPlugin(createStatusBar());
		}),
		lazyPlugin("notification", () => {
			const { createNotificationPlugin } =
				require("./plugins/notification.ts") as typeof import("./plugins/notification.ts");
			const { darwinNotificationAdapter } =
				require("./platform/darwin/notifications.ts") as typeof import("./platform/darwin/notifications.ts");
			return createNotificationPlugin(darwinNotificationAdapter());
		}),
		lazyPlugin("clipboard", () => {
			const { createClipboardPlugin } =
				require("./plugins/clipboard.ts") as typeof import("./plugins/clipboard.ts");
			const { darwinClipboardAdapter } =
				require("./platform/darwin/clipboard.ts") as typeof import("./platform/darwin/clipboard.ts");
			return createClipboardPlugin(darwinClipboardAdapter());
		}),
		lazyPlugin("opener", () => {
			const { createOpenerPlugin } =
				require("./plugins/opener.ts") as typeof import("./plugins/opener.ts");
			const { darwinOpenerAdapter } =
				require("./platform/darwin/opener.ts") as typeof import("./platform/darwin/opener.ts");
			return createOpenerPlugin(darwinOpenerAdapter());
		}),
		lazyPlugin("os", () => {
			const { createOsPlugin } =
				require("./plugins/os.ts") as typeof import("./plugins/os.ts");
			const { darwinOsAdapter } =
				require("./platform/darwin/os-info.ts") as typeof import("./platform/darwin/os-info.ts");
			return createOsPlugin(darwinOsAdapter());
		}),
		lazyPlugin("shortcuts", () => {
			const { createShortcutsPlugin } =
				require("./plugins/shortcuts.ts") as typeof import("./plugins/shortcuts.ts");
			const { darwinShortcutsAdapter } =
				require("./platform/darwin/shortcuts.ts") as typeof import("./platform/darwin/shortcuts.ts");
			return createShortcutsPlugin(darwinShortcutsAdapter());
		}),
		lazyPlugin("window-state", () => {
			const { createWindowStatePlugin } =
				require("./plugins/window-persist.ts") as typeof import("./plugins/window-persist.ts");
			const { windowWorkAreas } =
				require("./platform/darwin/screen.ts") as typeof import("./platform/darwin/screen.ts");
			return createWindowStatePlugin({
				native: windowAdapter(),
				app: appId,
				root: appRoot,
				workAreas: windowWorkAreas,
			});
		}),
		lazyPlugin("positioner", () => {
			const { createPositionerPlugin } =
				require("./plugins/positioner.ts") as typeof import("./plugins/positioner.ts");
			const { mainScreenFrame } =
				require("./platform/darwin/screen.ts") as typeof import("./platform/darwin/screen.ts");
			return createPositionerPlugin({
				native: windowAdapter(),
				screen: mainScreenFrame,
			});
		}),
		lazyPlugin("screen", () => {
			const { createScreenPlugin } =
				require("./plugins/screen.ts") as typeof import("./plugins/screen.ts");
			const { listScreens } =
				require("./platform/darwin/screen.ts") as typeof import("./platform/darwin/screen.ts");
			return createScreenPlugin({
				adapter: { list: listScreens },
				requires: "NSScreen screens",
			});
		}),
		lazyPlugin("menu", () => {
			const { createMenuPlugin } =
				require("./plugins/menu.ts") as typeof import("./plugins/menu.ts");
			const { darwinMenuAdapter } =
				require("./platform/darwin/menu-api.ts") as typeof import("./platform/darwin/menu-api.ts");
			return createMenuPlugin(darwinMenuAdapter());
		}),
		lazyPlugin("theme", () => {
			const { createThemePlugin } =
				require("./plugins/theme.ts") as typeof import("./plugins/theme.ts");
			const { darwinThemeAdapter } =
				require("./platform/darwin/theme.ts") as typeof import("./platform/darwin/theme.ts");
			return createThemePlugin(darwinThemeAdapter());
		}),
		lazyPlugin("dock", () => {
			const { createDockPlugin } =
				require("./plugins/dock.ts") as typeof import("./plugins/dock.ts");
			const { darwinDockAdapter } =
				require("./platform/darwin/dock.ts") as typeof import("./platform/darwin/dock.ts");
			return createDockPlugin(darwinDockAdapter());
		}),
		lazyPlugin("power", () => {
			const { createPowerPlugin } =
				require("./plugins/power.ts") as typeof import("./plugins/power.ts");
			const { darwinPowerAdapter } =
				require("./platform/darwin/power.ts") as typeof import("./platform/darwin/power.ts");
			return createPowerPlugin(darwinPowerAdapter());
		}),
		lazyPlugin("accessibility", () => {
			const { createAccessibilityPlugin } =
				require("./plugins/accessibility.ts") as typeof import("./plugins/accessibility.ts");
			const { darwinAccessibilityAdapter } =
				require("./platform/darwin/accessibility.ts") as typeof import("./platform/darwin/accessibility.ts");
			return createAccessibilityPlugin(darwinAccessibilityAdapter());
		}),
		lazyPlugin("navigation", () => {
			const { createNavigationPlugin } =
				require("./plugins/navigation.ts") as typeof import("./plugins/navigation.ts");
			const { darwinNavigationAdapter } =
				require("./platform/darwin/navigation.ts") as typeof import("./platform/darwin/navigation.ts");
			return createNavigationPlugin(darwinNavigationAdapter(webviewFor));
		}),
		lazyPlugin("findinpage", () => {
			const { createFindInPagePlugin } =
				require("./plugins/findinpage.ts") as typeof import("./plugins/findinpage.ts");
			const { darwinFindAdapter } =
				require("./platform/darwin/find.ts") as typeof import("./platform/darwin/find.ts");
			return createFindInPagePlugin(darwinFindAdapter(webviewFor));
		}),
		lazyPlugin("downloads", () => {
			const { createDownloadsPlugin } =
				require("./plugins/downloads.ts") as typeof import("./plugins/downloads.ts");
			const { darwinDownloadsAdapter } =
				require("./platform/darwin/downloads.ts") as typeof import("./platform/darwin/downloads.ts");
			return createDownloadsPlugin(darwinDownloadsAdapter({ webview: webviewFor }), {
				app: appId,
			});
		}),
		lazyPlugin("network", () => {
			const { darwinNetworkPlugin } =
				require("./runtime-network.ts") as typeof import("./runtime-network.ts");
			const { webviewConfiguration } =
				require("./platform/darwin/webview-configuration.ts") as typeof import("./platform/darwin/webview-configuration.ts");
			return darwinNetworkPlugin({ configuration: webviewConfiguration });
		}),
		lazyPlugin("crash-reporter", () => {
			const { createCrashReporterPlugin } =
				require("./plugins/crash-reporter.ts") as typeof import("./plugins/crash-reporter.ts");
			return createCrashReporterPlugin({
				root: appRoot,
				guard,
				native: crashNative,
			});
		}),
		lazyPlugin("i18n", () => {
			const { darwinI18n } =
				require("./runtime-i18n-scope.ts") as typeof import("./runtime-i18n-scope.ts");
			const { darwinLocaleAdapter } =
				require("./platform/darwin/locale.ts") as typeof import("./platform/darwin/locale.ts");
			return darwinI18n(fsScope, darwinLocaleAdapter());
		}),
	];
}
