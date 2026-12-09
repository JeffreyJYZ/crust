/**
 * The pieces of an app run that need no `App` instance: the URL a window loads, the platform a bare `run()` imports, event fan-out, and the every-window-closed watch. Split out of `app.ts` so the class stays the lifecycle; every rule here was measured, so they travel with the code.
 */

import type { CrustConfig } from "@/config";
import type { DarwinPlatform } from "@/platform/darwin";
import { attachDeepLinkDelivery, configureDeepLink, queueDeepLink } from "./app-deep-link.ts";
import {
	type AppEvent,
	type AppListener,
	type LifecycleSource,
	PUMP_INTERVAL_MS,
	type Platform,
} from "./app-types.ts";
import {
	launchActivateMode,
	setActivationRaise,
	setTestingActivation,
} from "./plugins/activation-policy.ts";
import { requireSpaceSupport, setTestingSpace } from "./plugins/space-policy.ts";

/** How often `run` checks whether every window has closed, when someone listens. */
const WINDOW_CHECK_INTERVAL_MS = 250;

export async function loadPlatform(config: CrustConfig): Promise<Platform> {
	// Before the platform exists: a probe's activation policy is what the first window create
	// reads, and `testing.activation` is honoured on every OS even though only macOS acts on it.
	setTestingActivation(config.testing?.activation);
	setTestingSpace(config.testing?.space);
	configureDeepLink(config);
	switch (process.platform) {
		case "darwin": {
			const darwin = await import("@/platform/darwin");
			// The one call `testing.activation: "on-demand"` may make, installed before any read.
			setActivationRaise((await import("@/platform/darwin/activation")).raiseAppOnce);
			return darwin.createPlatform({
				appName: config.app.name,
				activate: launchActivateMode(config.app.activate),
				icon: config.app.icon,
				microphone: config.security?.microphone !== undefined,
				// Issue the first navigation before finishLaunching and the bar install; the first
				// window runs them before it is ordered front, so the bar is never empty on screen.
				finishAtFirstWindow: true,
			});
		}
		case "linux":
		case "win32": {
			// A launch asking for its own Space must fail here by name, never run on the human's.
			requireSpaceSupport(process.platform);
			if (process.platform === "linux") {
				// The whole config, because the Linux platform reads the window list;
				// darwin takes the name and the `app.activate` policy.
				const linux = await import("@/platform/linux");
				return linux.createPlatform(config);
			}
			// `WindowsPlatformConfig` is `{ appName, userDataDir }`, so the whole config
			// rides along and the name their window class reads is added beside it  -
			// passing the bare config would register every app as "crust".
			// `userDataDir` is derived, not configured: WebView2 keeps cookies and profile state
			// there, and two crust apps launched from one machine would otherwise share one folder
			// when they happened to be built under the same executable name. It is the same
			// per-app root the store, crash records and window state already use.
			const windows = await import("@/platform/windows");
			// The state root lives with the window store, which no other platform's boot needs: a
			// darwin launch never reads it, and a built Windows app mounts the store when it saves.
			const { defaultStateRoot } = await import("./plugins/window-persist-store.ts");
			return windows.createPlatform({
				...config,
				appName: config.app.name,
				userDataDir: defaultStateRoot(config.app.id),
			});
		}
		default:
			throw new Error(
				`crust: no platform for ${process.platform}, macOS, Linux and Windows for now`,
			);
	}
}

/**
 * The macOS platform alone. The plugin layer reads Darwin-only members off it, so
 * `runtime.ts` needs the narrower type; every other OS reaches its platform
 * through `loadPlatform`, which is the same call with a wider return.
 */
export async function loadDarwinPlatform(config: CrustConfig): Promise<DarwinPlatform> {
	setTestingActivation(config.testing?.activation);
	setTestingSpace(config.testing?.space);
	configureDeepLink(config);
	const darwin = await import("@/platform/darwin");
	setActivationRaise((await import("@/platform/darwin/activation")).raiseAppOnce);
	return darwin.createPlatform({
		appName: config.app.name,
		activate: launchActivateMode(config.app.activate),
		icon: config.app.icon,
		microphone: config.security?.microphone !== undefined,
		// Same deferral as `loadPlatform`: the first window finishes the launch before showing.
		finishAtFirstWindow: true,
	});
}

/** Wake every listener of one event, in order, awaiting each. */
export async function emit(
	listeners: Map<AppEvent, Set<AppListener>>,
	event: AppEvent,
): Promise<void> {
	const set = listeners.get(event);
	if (!set) return;
	for (const listener of set) await listener();
}

/**
 * A mount step `run()` takes once the windows exist: build what can wait for the page.
 * The bridge is already live, so a handler registered here answers an invoke that
 * arrives mid-mount after its bounded wait instead of refusing.
 */
export type MountTask = (config: CrustConfig) => Promise<void>;

/**
 * Two check-phase turns: the cheapest yield that lets a request queued during a
 * synchronous stretch be served. Measured on Bun 1.4.4, one `setImmediate` never
 * reached the poll phase that answers it (0 of 5) and two did (5 of 5), at 0.06 ms
 * against 1.26 ms for `setTimeout(0)`. A due timer, the AppKit pump's next tick
 * among them, also runs between two turns.
 */
export async function yieldToEventLoop(): Promise<void> {
	await new Promise((resolve) => setImmediate(resolve));
	await new Promise((resolve) => setImmediate(resolve));
}

/**
 * Run every deferred mount in order; a throw is closed-windows-and-rethrow by `run()`.
 * A turn between mounts, not after the last: whatever `ready` starts should not wait on
 * a timer this loop added.
 */
export async function runMounts(mounts: readonly MountTask[], config: CrustConfig): Promise<void> {
	for (const [index, mount] of mounts.entries()) {
		await mount(config);
		if (index < mounts.length - 1) await yieldToEventLoop();
	}
}

/**
 * A deep link arrives before any page exists: the launch URL is claimed here, and the plugin's
 * `url()` answers it once a page asks. Nothing on a platform without the concept.
 */
export async function installLaunchDeepLink(): Promise<void> {
	if (process.platform !== "darwin") return;
	const link = await import("@/platform/darwin/deep-link");
	link.installDeepLinkHandler();
	attachDeepLinkDelivery();
	const launched = link.takeLaunchUrl();
	if (launched) queueDeepLink(launched);
	// A later URL is only stored by the native delegate. The C buffer is process-wide, so a fresh
	// adapter drains the same one the delegate filled; hand each URL to the app-wide sink on the
	// pump tick rather than letting it age there. The timer is unref'd: watching must not keep a
	// windowless app alive.
	const pending = link.darwinDeepLinkAdapter();
	const drain = setInterval(() => {
		const url = pending.takePendingUrl();
		if (!url) return;
		// `queueDeepLink` refuses malformed and foreign URLs itself; this catch is for a custom
		// link implementation that still throws, so one bad URL cannot kill the pump timer.
		try {
			queueDeepLink(url);
		} catch (error) {
			const text = error instanceof Error ? error.message : String(error);
			console.warn(`  deep-link refused ${JSON.stringify(url)}: ${text}`);
		}
	}, PUMP_INTERVAL_MS);
	drain.unref?.();
}

/**
 * Install the deep-link delegate, then start the run loop before the launch tail. The first
 * window issues its document request before it returns, and the bridge that answers it runs on
 * this thread, so AppKit must already be pumping while `finishLaunching`, the menu install and
 * the mounts run, or the fetch waits behind all of them. The returned stop is for a launch that
 * fails after this point: the pump timer would keep the process alive with its windows closed.
 * The `Platform` seam declares no stop, but every real platform has one, so a fake without it
 * is simply skipped.
 */
export async function beginLaunch(platform: Platform): Promise<() => void> {
	// The delegate first: the run loop must never turn before an opening URL can be recorded.
	await installLaunchDeepLink();
	platform.pump(PUMP_INTERVAL_MS);
	return () => {
		(platform as Platform & { stopPump?: () => void }).stopPump?.();
	};
}

export { RESERVED_PLUGIN_NAMES, mountable } from "./plugins/mountable.ts";
export { LIFECYCLE_CHECK_INTERVAL_MS, watchLifecycle } from "./app-watch.ts";
export { watchWindows } from "./app-window-poll.ts";
/**
 * `windowUrl` and `openWindows` moved to `app-windows.ts` when the frame restore pushed this file
 * past the line cap; `watchLifecycle` moved to `app-watch.ts` when lifecycle events did, and
 * `watchWindows` to `app-window-poll.ts` when the close-time revocation hook did. All are re-exported
 * so every caller and test keeps importing them from here.
 */
export { openWindows, windowUrl } from "./app-windows.ts";
