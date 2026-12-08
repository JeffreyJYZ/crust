/**
 * The public app surface: `main.ts` registers commands, mounts plugins and adds listeners, then awaits `app.run()`. The window machinery stays behind the `Platform` seam in `app-types.ts`, so macOS plugs in without this file knowing AppKit exists.
 * Through `startApp` the platform and config are attached before `main.ts` is imported; called bare (`bun src/main.ts`) it loads both itself, importing the platform lazily so macOS is not linked into a process that never opens a window.
 */
import { ensureAppLogger, logAppReady, logAppStart, logCommandRegistered } from "./app-log.ts";
import { closeConfiguredWindows } from "./app-cleanup.ts";
import { createQuitter, finishQuit } from "./app-quit.ts";
import { CrustError } from "@/bridge/errors";
import type { BridgeTarget } from "@/bridge/server.ts";
import { loadConfig } from "@/config/load.ts";
import type { CrustConfig } from "@/config/types.ts";
import { frameQuitListener, quitAfterSaving } from "./app-frames.ts";
import { type AppInfo, appInfo } from "./app-info.ts";
import {
	beginLaunch,
	type MountTask,
	loadPlatform,
	mountable,
	openWindows,
	runMounts,
} from "./app-loop.ts";
import { emitGuarded } from "./app-watch.ts";
import {
	APP_NAMESPACE,
	type AppEvent,
	type AppListener,
	type BridgeFactory,
	type CommandHandler,
	type Platform,
} from "./app-types.ts";
import { invokeCommand, type PluginDefinition } from "./plugins/define.ts";
import { frameMemory } from "./plugins/window-frame-memory.ts";
import { installLifecycleWatches } from "./app-watches.ts";

export type { AppInfo } from "./app-info.ts";
export type { MountTask } from "./app-loop.ts";
export * from "./app-types.ts";

export class App {
	readonly #commands = new Map<string, CommandHandler>();
	readonly #plugins = new Map<string, PluginDefinition>();
	readonly #listeners = new Map<AppEvent, Set<AppListener>>();
	readonly #mounts: MountTask[] = [];
	#platform?: Platform;
	#config?: CrustConfig;
	#bridge?: BridgeTarget;
	#bridgeFactory?: BridgeFactory;
	#started = false;
	readonly #quitter = createQuitter();

	/** Wire the platform and config in; `startApp` does this before `main.ts`, a test with a fake. */
	attach(platform: Platform, config: CrustConfig, bridge?: BridgeTarget): this {
		if (this.#started) throw new Error("crust: cannot attach a platform to a running app");
		this.#platform = platform;
		this.#config = config;
		if (bridge !== undefined) this.#bridge = bridge;
		return this;
	}

	/** Hand this instance the config without a platform: a launched `.app` runs with `/` as cwd,
	 * so without this `run()` fell back to `loadConfig()` and died with `no crust config in /`. */
	configure(config: CrustConfig): this {
		if (this.#started) throw new Error("crust: cannot configure a running app");
		this.#config = config;
		return this;
	}

	/** Create the bridge on the first `run()` instead of now, so the entry's plugins are in it. */
	deferBridge(factory: BridgeFactory): this {
		if (this.#started) throw new Error("crust: cannot start a bridge for a running app");
		this.#bridgeFactory = factory;
		return this;
	}

	/** Queue a mount for after the windows exist and before `ready`; each runs in order, once. */
	deferMount(mount: MountTask): this {
		if (this.#started) throw new Error("crust: cannot defer a mount after app.run() has started");
		this.#mounts.push(mount);
		return this;
	}

	/** Register the handler behind `invoke("<name>")` on the page side. */
	command(name: string, handler: CommandHandler): this {
		if (!name) throw new Error("crust: command name must not be empty");
		// The usual table loop registers `undefined` silently for a missing entry, and that
		// lands later as someone else's TypeError; refuse here, where the table is written.
		if (typeof handler !== "function") {
			throw new Error(
				`crust: command "${name}" needs a function handler, got ${typeof handler}`,
			);
		}
		if (this.#started)
			throw new Error(`crust: cannot register command "${name}" after app.run() has started`);
		if (this.#commands.has(name))
			throw new Error(`crust: command "${name}" is already registered`);
		this.#commands.set(name, handler);
		// The whole command surface at `debug`, so a built app at `info` stays quiet.
		logCommandRegistered(name);
		return this;
	}

	/** Mount a plugin of your own; `mountable` refuses a duplicate, a built-in or `app`. */
	use(plugin: PluginDefinition): this {
		if (this.#started)
			throw new Error("crust: cannot mount a plugin after app.run() has started");
		const definition = mountable(plugin, this.#plugins);
		this.#plugins.set(definition.name, definition);
		return this;
	}

	/** Every mounted plugin, in mount order. The bridge registers these as it starts. */
	plugins(): readonly PluginDefinition[] {
		return [...this.#plugins.values()];
	}

	/** True once `run()` has started the platform; the runtime's error path uses it to clean up. */
	get started(): boolean {
		return this.#started;
	}

	/** Listen for an app event. */
	on(event: AppEvent, listener: AppListener): this {
		const set = this.#listeners.get(event) ?? new Set<AppListener>();
		set.add(listener);
		this.#listeners.set(event, set);
		return this;
	}

	/** The app's own identity, the backend half of Butter's `getInfo`. */
	info(): AppInfo {
		return appInfo(this.#config);
	}

	/** Resolve a command for the bridge; an unknown name is an error, never a silent undefined. */
	async invoke(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
		const handler = this.#commands.get(name);
		if (!handler) throw new Error(`crust: unknown command "${name}"`);
		return await invokeCommand(handler, args);
	}

	/** Start the platform and the run loop, open the configured windows, emit `ready`, keep pumping. */
	async run(): Promise<void> {
		if (this.#started) throw new Error("crust: app.run() was already called");
		const config = this.#config ?? (await loadConfig()).config;
		const platform = this.#platform ?? (await loadPlatform(config));
		this.#config = config;
		this.#platform = platform;
		// A deferred bridge starts here: the entry's plugins are registered, but no window exists yet.
		if (this.#bridge === undefined && this.#bridgeFactory !== undefined) {
			this.#bridge = this.#bridgeFactory(config);
		}

		this.#started = true;
		ensureAppLogger(config);
		logAppStart(config, platform);
		await platform.start();
		const stopLaunch = await beginLaunch(platform);
		try {
			await openWindows(platform, config, this.#bridge, frameMemory());
			// The navigation is out; build what was deferred while the document loads.
			await runMounts(this.#mounts, config);
			// A signal restart never reaches a clean shutdown, so the frame is also saved on ⌘Q here.
			const frameQuit = frameQuitListener();
			if (frameQuit !== undefined) this.on("before-quit", frameQuit);
			// A throwing `ready` listener used to reject `run()` after start, leaving a half-run app.
			await emitGuarded(this.#listeners, "ready");
			logAppReady(platform);
			installLifecycleWatches(
				this.#listeners,
				platform,
				config,
				this.#quitter,
				this.#bridge,
				frameMemory(),
				() => this.quit(),
			);
		} catch (error) {
			// A pump started with the launch would outlive its closed windows, so it stops first.
			stopLaunch();
			// A failure here must not leave windows behind; `quit()` would exit(0) and hide the error.
			closeConfiguredWindows(platform, config);
			throw error;
		}
	}

	/** Quit the application, emitting the save-on-quit events before anything closes. */
	quit(): void {
		this.#quitter.begin("app.quit()", () => {
			quitAfterSaving(() => void finishQuit(this.#listeners, this.#platform));
		});
	}
}

/** Build an app bound to a platform and config. */
export function createApp(platform: Platform, config: CrustConfig, bridge?: BridgeTarget): App {
	return new App().attach(platform, config, bridge);
}

/** The singleton `main.ts` imports as `import { app } from "crust"`; inert until attached. */
export const app = new App();
