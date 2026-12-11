/**
 * The shared runtime: what `crust dev` spawns and what a built app runs. One `startApp` loads and validates the config, attaches the platform and config to the `app` singleton, imports the user's `main.ts`, creates the bridge on its first `run()` (mounted plugins, one `app` namespace; the native set mounts after the windows exist) and serves the page with the injected token and `invoke` shim.
 * An invoke that matches no handler is the bridge's structured error, never a crash. Pieces: `runtime-shim.ts`, `runtime-plugins.ts`, `runtime-host.ts`. Run directly it IS the backend: `bun run src/runtime.ts --config <path> --entry <path>`.
 */
import { dirname, join, resolve } from "node:path";
import { closeConfiguredWindows } from "@/app-cleanup.ts";
import { app, type App, type CommandHandler, type Platform } from "@/app.ts";
import { loadDarwinPlatform, loadPlatform } from "./app-loop.ts";
import { type AssetTable, type BridgeHandle, startBridge } from "@/bridge/server.ts";
import { loadConfig } from "@/config/load.ts";
import { validateConfig } from "@/config/schema.ts";
import type { CrustConfig } from "@/config/types.ts";
import { configureLogger, flushLogger } from "@/logging/logger";
import { type DarwinPlatform } from "@/platform/darwin";
import { PluginRegistry } from "@/plugins/registry";
import {
	bridgeBindFailure,
	isDirectory,
	preferredPortFor,
	publishDevHandshake,
	readIndex,
	resolveEntry,
	originOf,
	registerLateHandlers,
	withHandshakeCleanup,
} from "./runtime-host.ts";
import { runCrashGuardIfMarked } from "./runtime-crash-guard-mark.ts";
import { createAppNamespacePlugin } from "./runtime-app-deep-link.ts";
import { runRuntimeCli } from "./runtime-cli.ts";
import { registerShutdownSignals } from "./runtime-process.ts";
import { installFatalHandlers } from "./runtime-fatal.ts";
import { claimForLaunch, quitSecondInstance } from "./runtime-single.ts";
import { injectShim } from "./runtime-shim.ts";
import { setBridgeToken, tokenClearedOnStop } from "@/bridge/window-identity.ts";
import type { StartAppOptions } from "./runtime-options.ts";
/** How long an invoke may wait for a plugin that mounts while the page loads; 5 s covers a slow machine and still bounds a typo. */
export const PLUGIN_MOUNT_WAIT_MS = 5_000;
/**
 * Start a crust app. Resolves once the user's entry has run and `app.run()` has opened its
 * windows; the process then stays alive on the pump and the bridge (there is no `run()` return
 * to await). The returned handle is the bridge that was started, so a test can stop it.
 */
export async function startApp(options: StartAppOptions = {}): Promise<BridgeHandle> {
	// The guard is this executable launched a second time: read the marker before the lock and any config, because a guard opens no window and binds no port.
	if (await runCrashGuardIfMarked()) process.exit(0);
	registerShutdownSignals();
	const config =
		options.config !== undefined
			? validateConfig(options.config, "embedded config")
			: (await loadConfig({ configPath: options.configPath })).config;
	const projectDir = options.configPath ? dirname(resolve(options.configPath)) : process.cwd();
	const root = options.root ?? join(projectDir, "public");
	const appPlugin = createAppNamespacePlugin();

	// The logger points at this app's data root before the entry runs, so a `main.ts` command registered a moment from now already logs to the right file (`crust dev` raises the level).
	configureLogger({
		appId: config.app.id,
		...config.logging,
		dev: process.env.CRUST_DEV === "1",
	});
	installFatalHandlers();
	const attachPlatform = options.attachPlatform !== false;
	// The lock is claimed before the platform exists, so a second launch raises the running copy and never builds AppKit, imports the entry or opens a window.
	const single = await claimForLaunch(config, attachPlatform, projectDir);
	if (!single.acquired) {
		await quitSecondInstance(single.pid, { activate: single.activate });
		await flushLogger();
		process.exit(0);
	}
	// The platform is built before the entry because the window adapter reads labels and native pointers from the instance `app.attach` receives; constructing it starts nothing (`app.run()` calls `start()`). Darwin is selected first because `nativePlugins` reads Darwin-only members; every other OS takes `loadPlatform`.
	const darwinPlatform: DarwinPlatform | undefined =
		attachPlatform && process.platform === "darwin"
			? await loadDarwinPlatform(config)
			: undefined;
	const platform: Platform | undefined =
		darwinPlatform ?? (attachPlatform ? await loadPlatform(config) : undefined);

	const frontendRoot = (await isDirectory(root)) ? root : undefined;
	const indexHtml = await readIndex(frontendRoot, options.assets);

	// The bridge starts as soon as `run()` does, with only what exists by then: the entry's own plugins and the `app` namespace. Native plugins mount after the windows are created (`mountPlugins`), and the live handler table lets a first-script invoke wait for them.
	const registry = options.registry ?? new PluginRegistry();
	let bridge: BridgeHandle | undefined;
	const startBridgeFor = (runConfig: CrustConfig): BridgeHandle => {
		if (bridge !== undefined) return bridge;
		registry.register(...app.plugins(), appPlugin);
		// An entry still awaiting before its first `app.use` (a floating `main()`) mounts after
		// this snapshot; the sink registers those into the live handler table, as the deferred
		// native mount does, instead of answering `unknown-command` when the page calls.
		app.setPluginSink((plugin) => {
			registry.register(plugin);
			if (bridge !== undefined) registerLateHandlers(bridge, plugin);
		});
		const preferred = preferredPortFor(runConfig.app.id);
		let bindError: unknown;
		for (let offset = 0; offset <= 20; offset++) {
			try {
				bridge = startBridge({
					handlers: registry,
					handlerWaitMs: PLUGIN_MOUNT_WAIT_MS,
					assets: options.assets,
					root: frontendRoot,
					indexHtml: indexHtml ? injectShim(indexHtml) : undefined,
					spaFallback: runConfig.browser?.spaFallback ?? undefined,
					csp: runConfig.security?.csp,
					// The capability table is compiled once inside `startBridge`; the config section goes in whole so the bridge itself decides what "absent" means.
					security: runConfig.security,
					windows: runConfig.windows,
					devOrigin: runConfig.dev?.url ? originOf(runConfig.dev.url) : undefined,
					// Walk upward from the app's stable port; the last attempt lets the OS pick, so a machine with no free port still starts.
					port: offset === 20 ? 0 : preferred + offset,
				});
				bindError = undefined;
				break;
			} catch (error) {
				bindError = error;
			}
		}
		if (!bridge) throw bridgeBindFailure(preferred, bindError);
		// The handshake only exists for a dev server: mint while the handle is in scope and publish the document token, never the seed. A built app never writes it.
		if (runConfig.dev?.url) {
			publishDevHandshake(
				projectDir,
				bridge,
				runConfig.windows.map((window) => window.label),
			);
		}
		console.log(
			`  bridge    ${bridge.url}${runConfig.dev?.url ? `  (page from ${runConfig.dev.url})` : ""}`,
		);
		// `window.create` builds a document URL where no bridge handle is in scope, so record the token here for every start path. Under `crust dev` the Vite page injects its own `__CRUST__`, and publishing the token there would only put it in a log.
		setBridgeToken(runConfig.dev?.url ? undefined : bridge.token, bridge.url);
		// The handle clears what it recorded when it stops: no stale credential for the next window.
		const stopped = tokenClearedOnStop(bridge);
		return (bridge =
			runConfig.dev?.url === undefined ? stopped : withHandshakeCleanup(stopped, projectDir));
	};

	/**
	 * Build and register the late plugins, once; `run()` takes this after the windows exist.
	 * Memoized as a promise: a floating entry `main()` lets the fallback mount while `run()`
	 * is in flight, and the deferred mount must join that mount, not build a second set.
	 */
	let mounting: Promise<void> | undefined;
	const mountPlugins = (runConfig: CrustConfig): Promise<void> => {
		const live = bridge;
		if (live === undefined) return Promise.resolve();
		// Its graph loads after the window, not with the import a launch pays for.
		mounting ??= import("./runtime-plugins.ts").then(({ mountNativePlugins }) =>
			mountNativePlugins({
				config: runConfig,
				platform: darwinPlatform,
				registry,
				bridge: live,
				extra: [single.plugin],
			}),
		);
		return mounting;
	};

	app.deferBridge((runConfig) => {
		const started = startBridgeFor(runConfig);
		return { url: started.url, token: started.token };
	});
	// The build waits for the window on purpose: the page's first fetch is in flight, and a script that invokes before its plugin is built waits in the bridge.
	app.deferMount(mountPlugins);
	if (platform) app.attach(platform, config);
	else app.configure(config);

	const entry = options.entryModule;
	const entryPath = entry !== undefined ? undefined : await resolveEntry(options.entry);
	if (entry === undefined && entryPath === undefined) {
		throw new Error(`crust: no backend entry, expected src/main.ts or main.ts, or pass entry`);
	}

	try {
		if (entry !== undefined) await entry();
		else await import(entryPath as string);
	} catch (error) {
		await bridge?.stop();
		// An entry that failed after `app.run()` started would otherwise leave a platform running with open windows and no bridge. `app.run()` closes its own windows on failure; this arm covers a throw after `await app.run()`, and `platform.quit()` would hide the real error.
		if (app.started && platform !== undefined) {
			closeConfiguredWindows(platform, config);
		}
		throw error;
	}

	// An entry that never calls `run()` still gets a bridge, and every plugin mounted.
	const fallback = startBridgeFor(config);
	if (!app.started) await mountPlugins(config);
	return fallback;
}

/** The one argument parser both this module and the CLI accept. */
export { parseRuntimeArgs } from "./runtime-process.ts";

if (import.meta.main) runRuntimeCli();

export type { App, BridgeHandle, CommandHandler, StartAppOptions };
