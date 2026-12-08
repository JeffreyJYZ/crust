/**
 * The app surface's types, kept apart from the class so `app.ts` reads as the lifecycle it is. `Platform` is the whole native surface crust depends on, one implementation per OS; `app.ts` re-exports every name here.
 */

import { CrustError } from "@/bridge/errors";
import type { BridgeTarget } from "@/bridge/server.ts";
import type { CrustConfig } from "@/config";

/** Where a window points and how it is sized. Mirrors a config window entry. */
export interface WindowOptions {
	label: string;
	url?: string;
	width?: number;
	height?: number;
	minWidth?: number;
	title?: string;
	/**
	 * `false` shows the window without making it key, frontmost or active, the passive create a
	 * probe uses so it never steals the front. Absent (or `true`) is the platform's ordinary create.
	 * macOS: `orderFrontRegardless` and no activation selector; Windows: `SW_SHOWNOACTIVATE`;
	 * Linux: the plain show, which never presents.
	 */
	activate?: boolean;
}

/** A created window. The label is what `Platform.window(label)` looks it up by. */
export interface WindowHandle {
	label: string;
}

/**
 * The whole native surface crust depends on, one implementation per OS: `start` brings up the application, `pump` runs the Cocoa run loop on a timer, `createWindow` opens a window, `window` returns it or undefined once closed, `destroy` closes one window and forgets its label, `quit` ends the application.
 */
export interface Platform {
	start(): Promise<void>;
	pump(intervalMs: number): void;
	/**
	 * Stop the pump a launch started. Optional because a platform may have no timer to stop;
	 * darwin's pump is a self-rearming timer, and a launch that fails must not leave it running.
	 */
	stopPump?(): void;
	/**
	 * Report the first painted frame: `listener` runs once, after the platform's first display
	 * turn with a visible window. Returns whether this platform can report paint at all; one
	 * that cannot omits this, and the caller proceeds without waiting.
	 */
	afterFirstPaint?(listener: () => void): boolean;
	createWindow(options: WindowOptions): WindowHandle;
	window(label: string): WindowHandle | undefined;
	/**
	 * Close one window and forget its label. Every platform holds windows by label, so a platform
	 * that cannot close one is a defect, not an optional extra; `quit()` drives this for every
	 * open label. Closing leaves every other window open.
	 */
	destroy(label: string): void;
	quit(): void;
	/**
	 * Every label the platform still holds open. Optional because it is the honest answer to "is
	 * anything still on screen": `window.create` opens windows under labels the config never names,
	 * so a platform that omits this is watched by its config windows only.
	 */
	windowLabels?(): string[];
	/**
	 * Optional source of lifecycle events the native side observes (activate,
	 * before/will quit, reopen). A platform with no such concept omits this, or
	 * returns `unsupportedLifecycle(...)`, so no event is ever faked.
	 */
	lifecycle?(): LifecycleSource;
}

export type AppEvent =
	"ready" | "window-all-closed" | "activate" | "before-quit" | "will-quit" | "reopen" | "error";
/**
 * The optional argument is the `error` event's payload: a lifecycle refusal is handed to listeners
 * as the real `CrustError` (`not-implemented`, with `requires`), so a subscriber learns *why* its
 * event can never arrive. Every other event calls the same listener with `undefined`, so an
 * existing zero-argument listener stays valid.
 */
export type AppListener = (error?: Error) => void | Promise<void>;
export type CommandHandler = (args: Record<string, unknown>) => unknown | Promise<unknown>;

/**
 * A drainable queue of native lifecycle events. `take` returns every event
 * recorded since the last call. A `before-quit` is a request: the app drives its
 * own `quit()` from it, so listeners run while windows still exist. `settle` stays
 * for sources that still defer; macOS no longer defers termination.
 */
export interface LifecycleSource {
	take(): AppEvent[];
	settle?(): void;
	/**
	 * Tell the platform this process is quitting on its own terms, so a terminate it initiates is
	 * not deferred waiting for a reply. macOS defers `applicationShouldTerminate:` to let a
	 * `before-quit` listener finish; that is right for a user's ⌘Q and wrong for `platform.quit()`,
	 * which is already the decision, measured as a windowless process alive for 40 s.
	 */
	immediate?(): void;
}

/** An honest answer for a platform with no lifecycle notifications to bridge. */
export function unsupportedLifecycle(requires: string): LifecycleSource {
	return {
		take: () => {
			throw new CrustError(
				"not-implemented",
				`crust: lifecycle events need ${requires}, which this platform does not provide`,
			);
		},
	};
}

/**
 * The namespace a two-argument `window.crust.invoke(name, args)` is rewritten
 * into by the shim `startApp` injects. Reserved: no project plugin may claim it.
 */
export const APP_NAMESPACE = "app";

/**
 * Builds the bridge on demand and returns where its pages load from plus the credential they must
 * present. A bare URL is not enough: the document route refuses a request that cannot prove it was
 * sent to a window the app opened, so the caller needs the token as well as the address.
 */
export type BridgeFactory = (config: CrustConfig) => BridgeTarget;

/**
 * Cocoa pump tick, from `site/app/docs/design/page.mdx`: JavaScript pumps on a 16 ms timer; the
 * shim passes a 4 ms deadline with a 2 ms fallback, while the runloop sweep's best slice was 0.25 ms.
 */
export const PUMP_INTERVAL_MS = 16;
