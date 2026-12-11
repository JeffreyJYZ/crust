/**
 * The watches `App.run()` installs after `ready`, split out of `app.ts` so the
 * class stays the lifecycle and under the line cap: a native lifecycle drain,
 * the every-window-closed watch, and the default Dock-click reopen. A user's
 * `reopen` listener is the documented override of the last one.
 */

import type { BridgeTarget } from "@/bridge/server.ts";
import type { CrustConfig } from "@/config";
import type { Quitter } from "./app-quit.ts";
import type { AppEvent, AppListener, Platform } from "./app-types.ts";
import { openMissingWindows } from "./app-windows.ts";
import { reportLifecycleRefusal } from "./app-lifecycle-errors.ts";
import { watchAllClosed } from "./app-window-watch.ts";
import { watchLifecycle } from "./app-watch.ts";
import type { FrameMemory } from "./plugins/window-frame-memory.ts";

export function installLifecycleWatches(
	listeners: Map<AppEvent, Set<AppListener>>,
	platform: Platform,
	config: CrustConfig,
	quitter: Quitter,
	bridge: BridgeTarget | undefined,
	memory: FrameMemory | undefined,
	onBeforeQuit: () => void,
): void {
	const lifecycle = platform.lifecycle?.();
	const lifecycleCheck = lifecycle
		? watchLifecycle(listeners, lifecycle, undefined, onBeforeQuit)
		: undefined;
	let windowCheck: ReturnType<typeof setInterval> | undefined;
	// Installed for every app with a bridge, not only one with a `window-all-closed` listener: a
	// closed window's token must be revoked on the title-bar path too (8.5.1).
	if (listeners.get("window-all-closed")?.size || bridge?.revokeWindow !== undefined) {
		windowCheck = watchAllClosed(
			listeners,
			config,
			platform,
			() => quitter.begin("window-all-closed"),
			bridge,
		);
	}
	quitter.timers(windowCheck, lifecycleCheck);

	// A Dock click with no window must reach something. An app that registers its own `reopen`
	// listener owns that behaviour; otherwise the runtime recreates the configured windows. Called
	// here, after main.ts, so a user listener is the override.
	if (!listeners.get("reopen")?.size) {
		const set = listeners.get("reopen") ?? new Set<AppListener>();
		set.add(() => {
			void openMissingWindows(platform, config, bridge, memory).catch((cause) => {
				const error = cause instanceof Error ? cause : new Error(String(cause));
				reportLifecycleRefusal(new Error(`reopen: ${error.message}`), listeners);
			});
		});
		listeners.set("reopen", set);
	}
}
