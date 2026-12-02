/**
 * A freshly created NSWindow is not in the registry until `createNativeWindow` returns. A throw
 * anywhere after `shim_window_new` would leave a raised window nobody can close, so the failure
 * path owns it: send `-close` and then `-release`. `setReleasedWhenClosed: 0` at creation means
 * `-close` alone does not release the object; a closed-but-retained window would still linger.
 */
import { S } from "./objc.ts";

export interface WindowCleanup {
	close(win: number): void;
	release(win: number): void;
}

export const nativeWindowCleanup: WindowCleanup = {
	close: (win) => S.v0(win, "close"),
	release: (win) => S.v0(win, "release"),
};

/** Close and release a window that never reached the registry. Never mask the original failure. */
export function abandonCreatedWindow(
	win: number,
	cleanup: WindowCleanup = nativeWindowCleanup,
): void {
	try {
		cleanup.close(win);
	} catch {
		// A failed close must not skip the release: the object is still retained.
	}
	try {
		cleanup.release(win);
	} catch {
		// Nothing else can be done for a window that is already off the registry.
	}
}

/** Establish the cleanup boundary before any step can raise, including `raiseWindow`. */
export function withWindowCleanup<T>(
	win: number,
	build: () => T,
	cleanup: WindowCleanup = nativeWindowCleanup,
): T {
	try {
		return build();
	} catch (error) {
		abandonCreatedWindow(win, cleanup);
		throw error;
	}
}
