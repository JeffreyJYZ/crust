/**
 * The plugins `startApp` registers: the platform's adapted core four, the window plugin the platform owns, and the runtime's own `app` namespace. Split out of `runtime.ts` because each needs a different instance, AppKit adapters, the running platform, or the `app` singleton.
 *
 * Every plugin module is imported where its plugin is built, never through the whole barrel, so a namespace this launch does not register is never loaded. The darwin arm lives in `runtime-plugins-darwin.ts`; what stays here is the orchestration both arms share.
 */

import { yieldToEventLoop } from "@/app-loop.ts";
import { bootMark } from "@/boot-marks-lazy.ts";
import type { BridgeHandle } from "@/bridge/server.ts";
import type { CrustConfig, ShellConfig } from "@/config";
import { warnStartupRisks } from "@/plugins/capability-warning.ts";
import type { PluginDefinition } from "@/plugins/define";
import { lazyPlugin } from "@/plugins/lazy.ts";
import type { PluginRegistry } from "@/plugins/registry";
import { defaultStateRoot } from "@/plugins/window-persist-store";
import { dataPlugins } from "@/runtime-data-plugins.ts";
import { featurePlugins } from "@/runtime-feature-plugins.ts";
import { scopedPlugins } from "@/runtime-i18n-scope.ts";
import { platformKeychainPlugin } from "@/runtime-keychain";
import { nativePluginOptions } from "@/runtime-native-options.ts";
import { shellPluginOptions, sidecarPluginOptions } from "@/runtime-plugin-options.ts";
import {
	type NativePluginOptions,
	optionsOf,
	otherPlatformPlugins,
} from "@/runtime-plugins-other.ts";
import { selectedPlugins } from "@/runtime-shim.ts";
import { registerLateHandlers } from "@/runtime-host.ts";
import { darwinPlugins } from "./runtime-plugins-darwin.ts";

export type { NativePluginOptions } from "@/runtime-plugins-other.ts";
/**
 * The `app` namespace moved to `runtime-app-namespace.ts` when this file crossed the 200-line cap.
 * The re-export goes through the wrapper in `runtime-app-deep-link.ts`, which arms page-side deep-link
 * delivery when a page invokes `app.info()`/`app.invoke()`, the one place a page's `ctx.emit` exists
 * outside the bridge. Every caller keeps importing it from here.
 */
export { createAppNamespacePlugin } from "./runtime-app-deep-link.ts";

/** The no-op hook: a plain test or tool call builds with no yields at all. */
const noYield = async (): Promise<void> => {};

/**
 * A turn between build stages, so a mount that runs while the page loads never holds the
 * bridge's document request for its whole duration. Default is no turn: only a caller
 * that shares the thread with the bridge (`mountNativePlugins`) passes a real one.
 */
export type YieldBetween = () => Promise<void>;

/**
 * Swap in the platform's native plugins. `dialog` and `window` are the two with a native half; each default export answers `not-implemented` and the real answer arrives through that plugin's `create*Plugin` hook, with `window` appended here because it also needs the running platform.
 * `shell` has no native half but needs the config's allowlist, so it is built here too: with no `shell` section the allowlist is empty and every `spawn` is refused by name.
 * `updater` is registered only when the config has an `updater` section: an app with no update story then carries no download-and-replace surface, and naming it in `plugins` is the unknown-plugin error it should be. Its module loads on that same condition.
 * The updater self-gates `install` and `relaunch` on `process.platform`: off macOS they refuse with `unsupported-platform` rather than advertising an update path that cannot finish (`open -n` and the `.app` swap are macOS-shaped).
 * No platform, or not macOS, keeps the honest answers and still registers the plugin under its own name so `selectedPlugins` matches `config.plugins`.
 */
export async function nativePlugins(
	core: readonly PluginDefinition[],
	platform: import("@/platform/darwin").DarwinPlatform | undefined,
	options: NativePluginOptions | ShellConfig = {},
	os: string = process.platform,
	yieldBetween: YieldBetween = noYield,
): Promise<PluginDefinition[]> {
	const {
		shell,
		sidecar,
		updater,
		fs,
		app: appId,
		pty,
		preview,
		browser,
		security,
	} = optionsOf(options);
	const features = await featurePlugins({ pty, preview, browser });
	bootMark("featurePluginsBuilt");
	await yieldBetween();
	// One data directory per app id; a static import, because the store is built before any platform.
	const appRoot = defaultStateRoot(appId ?? "crust");
	// `fs` and `i18n.load` share the configured boundary and the app's own state root; with no
	// scope both behave as before. The root keeps persisted grants per app (finding 10).
	const { scope: fsScope, i18n, scoped } = scopedPlugins(fs, { root: appRoot, app: appId });
	// The shell allowlist and the sidecar manifest are read on the first call that needs them, not at
	// launch: a namespace a page never reaches costs nothing, and one it does reach still answers.
	const shellPlugin = lazyPlugin("shell", () => {
		const { createShellPlugin } =
			require("./plugins/shell.ts") as typeof import("./plugins/shell.ts");
		return createShellPlugin(shellPluginOptions(shell));
	});
	const sidecarPlugin = lazyPlugin("sidecar", () => {
		const { createSidecarPlugin } =
			require("./plugins/sidecar.ts") as typeof import("./plugins/sidecar.ts");
		return createSidecarPlugin(sidecarPluginOptions(sidecar));
	});
	const updaterPlugins: PluginDefinition[] = [];
	if (updater !== undefined) {
		updaterPlugins.push(
			lazyPlugin("updater", () => {
				const { createUpdaterPlugin } =
					require("./plugins/updater.ts") as typeof import("./plugins/updater.ts");
				return createUpdaterPlugin(undefined, updater);
			}),
		);
	}
	// The two halves of the allow-all-beside-a-config-key pair, named once at startup.
	warnStartupRisks(updater, security);
	await yieldBetween();
	// `store`, `database` and `stronghold` all own a file; dataPlugins gives them one per-app root
	// rather than the machine-wide `crust/` path the bare registrations used.
	const data = dataPlugins(appRoot);
	const keychainPlugin = platformKeychainPlugin();
	bootMark("dataPluginsBuilt");
	await yieldBetween();
	// `os` is a parameter so the win32 arm is provable on a machine that is not Windows: the
	// registry picks the adapter by OS, and no adapter branches on `process.platform` itself.
	if (!platform || os !== "darwin") {
		const { powerPlugin } = await import("@/plugins/power");
		const other = await otherPlatformPlugins({
			core,
			scoped,
			i18n,
			app: appId,
			root: appRoot,
			power: powerPlugin,
			shell: shellPlugin,
			sidecar: sidecarPlugin,
			store: data.store,
			database: data.database,
			stronghold: data.stronghold,
			keychain: keychainPlugin,
			updater: updaterPlugins,
			os,
		});
		await yieldBetween();
		return [...other, ...features];
	}
	const darwin = await darwinPlugins({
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
	});
	await yieldBetween();
	return darwin;
}

/**
 * Build the plugins that need the platform and register them into a bridge that is
 * already serving. `run()` calls it once the first window exists and its navigation has
 * begun, so WebKit's first-document fetch covers this work instead of following it; an
 * invoke that arrives first waits inside the bridge (`handlerWaitMs`) rather than
 * answering unknown-command. The registry is the one the bridge started with, so a
 * duplicate name is refused there before any handler reaches the live table.
 */
export async function mountNativePlugins(input: {
	config: CrustConfig;
	platform: import("@/platform/darwin").DarwinPlatform | undefined;
	registry: PluginRegistry;
	bridge: BridgeHandle;
	/** Plugins built outside `nativePlugins` that still belong to the same late set. */
	extra?: readonly PluginDefinition[];
}): Promise<void> {
	bootMark("pluginMountEntered");
	// The bridge serves the document on this same thread, so the very first thing the mount
	// does is hand it back: a request that arrives while the plugins build is answered at the
	// next turn instead of waiting for the whole mount.
	await yieldToEventLoop();
	const core = (await import("@/plugins/core")).corePlugins;
	bootMark("corePluginsImported");
	const built = [
		...(await nativePlugins(
			core,
			input.platform,
			nativePluginOptions(input.config),
			process.platform,
			yieldToEventLoop,
		)),
		...(input.extra ?? []),
	];
	bootMark("nativePluginsBuilt");
	// A last turn before the registration loop: an invoke queued during the build is
	// answered, and the handlers then land together rather than one page call at a time.
	await yieldToEventLoop();
	const late = selectedPlugins(input.config, built);
	input.registry.register(...late);
	for (const plugin of late) registerLateHandlers(input.bridge, plugin);
	bootMark("nativeHandlersRegistered");
}
