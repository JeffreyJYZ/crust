/**
 * The macOS `Platform`: AppKit's lifecycle and the pump, with window
 * construction and tracking in their own modules.
 */
import type { LifecycleSource, Platform, WindowHandle, WindowOptions } from "@/app.ts";
import { testingSpace } from "@/plugins/space-policy";
import { type Activation, activateAppOnce, effectiveActivateMode } from "./activation.ts";
import { finishAppKit, startAppKit } from "./appkit.ts";
import { applyDockIcon } from "./dock-icon.ts";
import { reportLaunchState } from "./launch-report.ts";
import { shim } from "./shim-instance.ts";
import { bindPlatformWindows } from "./platform-bindings.ts";
import type { DarwinOptions } from "./platform-options.ts";
import { previewPending, setPreviewOwnerResolver } from "./preview-state.ts";
import { BOOT_PUMP_INTERVAL_MS, createPump } from "./pump.ts";
import { runLoopMode } from "./run-loop-mode.ts";
import { createNativeWindow } from "./window-create.ts";
import { createWindowStore, type DarwinWindowStore } from "./window-store.ts";

/** The macOS `Platform`: the pump and its timer are testable without a window. */
export class DarwinPlatform implements Platform {
	readonly #appName: string;
	#app = 0;
	/** `app.icon`, applied to the dock so a dev launch and a built app look the same. */
	readonly #icon: string | undefined;
	/** `app.activate`: when a window create may bring the app forward. */
	#activateMode: Activation["mode"];
	/** Defer `finishLaunching` and the bar to the first window, so its navigation is issued first. */
	#finishAtFirstWindow: boolean;
	readonly #microphone: boolean;
	#started = false;
	/** The pump timer and its per-tick preview poll; `pump.ts` owns the re-arming chain. */
	readonly #pump = createPump({
		// Boot dials, env-gated and off by default until measured: park the first drain until
		// the first load, and tick fast for the first BOOT_TICK_COUNT ticks (see pump.ts).
		deferFirstTick: process.env.CRUST_DEFER_FIRST_PUMP_TICK === "1",
		bootIntervalMs:
			process.env.CRUST_FAST_BOOT_PUMP === "1" ? BOOT_PUMP_INTERVAL_MS : undefined,
		beforeTick: () => {
			// The gate is a boolean until a panel is up, so an app without preview pays nothing.
			if (previewPending()) require("./preview-lifetime.ts").previewOwnerCheck();
		},
	});
	readonly #windows: DarwinWindowStore;

	constructor(options: DarwinOptions = {}, windows?: DarwinWindowStore) {
		this.#appName = options.appName ?? "crust";
		this.#activateMode = options.activate ?? "always";
		this.#finishAtFirstWindow = options.finishAtFirstWindow === true;
		this.#icon = options.icon;
		this.#microphone = options.microphone === true;
		this.#windows = windows ?? createWindowStore(() => this.#app);
		// `featurePlugins` builds the browser plugin before the darwin arm of `runtime-plugins.ts`
		// is reached, so surfaces and native navigation look their host up through this binding.
		bindPlatformWindows(this);
		// The native owner of a QuickLook panel comes from the same registry a `window` command
		// uses, so a closed label cannot own a panel: show refuses before one is installed.
		setPreviewOwnerResolver((label) => {
			const chosen = label ?? this.#windows.labels()[0];
			if (chosen === undefined || this.#windows.handle(chosen) === undefined) return 0;
			return this.#windows.native(chosen) ?? 0;
		});
	}

	/**
	 * Compile the shim, preflight every selector, then bring AppKit up in the
	 * measured order: NSApplicationLoad → sharedApplication → policy.
	 */
	async start(): Promise<void> {
		if (this.#started) return;
		shim();
		this.#app = startAppKit(this.#appName);
		// The bar must exist before the first window shows, not before its navigation: a window
		// created before both composites exactly like one after (measured 2026-12-08), so the
		// runtime defers this pair to the first show and the page starts loading first.
		if (!this.#finishAtFirstWindow) finishAppKit(this.#appName, this.#app);
		runLoopMode();
		this.#started = true;
		// The packaged `.app` carries `app.icon` in its plist; `crust dev` had nothing, so the same app
		// showed the generic dock icon. Applied here, after AppKit is up and the tile is live.
		applyDockIcon(this.#icon);
		// Recorded because an inactive app is one macOS will not let you click into, and an
		// unbundled `crust dev` runtime is exactly the case where activation is refused.
		reportLaunchState(this.#app);
	}

	/** Pump Cocoa from a self-rearming chain; the timer, its validation and its poll live in `pump.ts`. */
	pump(intervalMs: number): void {
		this.#pump.start(intervalMs, () => shim().symbols.shim_pump(runLoopMode()));
	}

	/** Stop the pump timer. `quit()` calls this; tests call it directly. */
	stopPump(): void {
		this.#pump.stop();
	}

	get pumping(): boolean {
		return this.#pump.pumping;
	}

	get ticks(): number {
		return this.#pump.ticks;
	}

	/** Validate the label, build the native window, then track it; `createNativeWindow` owns the AppKit ordering traps. */
	createWindow(options: WindowOptions): WindowHandle {
		const label = options.label;
		if (!label) throw new Error("createWindow: label must not be empty");
		if (this.#windows.has(label))
			throw new Error(`createWindow: window "${label}" already exists`);

		const handle: WindowHandle = { label };
		const activation: Activation = {
			mode: this.activateMode,
			once: () => this.activateOnce(),
		};
		const pointers = createNativeWindow(label, options, activation, this.#microphone, () =>
			finishAppKit(this.#appName, this.#app),
		);
		this.#windows.track(handle, pointers);
		// The load was issued inside `createNativeWindow`, ahead of the raise, so a deferred
		// first tick may run from here on, overlapping the web process start. Later windows no-op.
		this.#pump.releaseFirstTick();
		// `testing.space`: tracked first, so a throw here still has a label the error path closes.
		// The Space unit compiles SkyLight, so it is loaded only when the config asked for it.
		if (testingSpace() === "own") require("./space-window.ts").placeProbeWindow(pointers.win);
		return handle;
	}

	/** The policy this platform runs under: `always` by default, `never` in a test run. */
	get activateMode(): Activation["mode"] {
		return effectiveActivateMode(this.#activateMode);
	}

	/** The absolute URL a tracked window was asked to load. */
	windowUrl(label: string): string | undefined {
		return this.#windows.url(label);
	}

	/** The handle while the window is still open; closed entries are pruned. */
	window(label: string): WindowHandle | undefined {
		return this.#windows.handle(label);
	}

	/** The labels this platform still tracks, in creation order. */
	windowLabels(): string[] {
		return this.#windows.labels();
	}

	destroy(label: string): void {
		this.#windows.destroy(label);
	}

	/** Lifecycle events recorded by the app delegate deep-link already installs. */
	lifecycle(): LifecycleSource {
		return (
			require("./lifecycle.ts") as typeof import("./lifecycle.ts")
		).darwinLifecycleSource();
	}

	/** The native `NSWindow *` behind a tracked label; undefined when never created. */
	nativeWindow(label: string): number | undefined {
		return this.#windows.native(label);
	}

	/**
	 * The `WKWebView *` behind a tracked label while the window is open; undefined when the
	 * label was never created or the window has closed. What a native surface resolves a
	 * command's `label` against, so it acts on that window rather than the first one.
	 */
	webview(label: string): number | undefined {
		return this.#windows.webview(label);
	}

	/** The window device number while open, 0 once closed, undefined when unknown. */
	windowNumber(label: string): number | undefined {
		return this.#windows.number(label);
	}

	/** Activate the app at most once per process; a failure is cosmetic and never loses a window. */
	activateOnce(): void {
		activateAppOnce(this.#app);
	}

	/** Stop the pump, close every window through `destroy`, mark the quit deliberate, then leave. */
	quit(): void {
		const { runQuit } = require("./quit.ts") as typeof import("./quit.ts");
		const { QUIT_DRAINS } = require("./quit-drains.ts") as typeof import("./quit-drains.ts");
		runQuit({
			stop: () => this.stopPump(),
			labels: () => this.#windows.labels(),
			destroy: (label) => this.destroy(label),
			drains: QUIT_DRAINS,
			immediate: () => this.lifecycle().immediate?.(),
			app: this.#app,
			leave: (code) => process.exit(code),
		});
	}
}
