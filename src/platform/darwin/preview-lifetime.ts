/**
 * The panel's lifetime outside a `show`: when it must be ordered out, and when the pump must check it.
 * Split from `preview.ts` at the line cap, and along a real seam: the adapter builds and shows a
 * panel, while these three answer "is one still up, and whose is it" — the state a quit and a window
 * close race against.
 *
 * **The panel is not a child of the window.** It floats over it as its own window, which is why
 * `previewWindowClosed` exists for a `window.close` path and `previewOwnerCheck` from the pump for the
 * window's own red button, which never reaches `Platform.destroy`.
 */
import { darwinPreviewNative, type PreviewNative } from "./preview-unit.ts";

/** Whether any panel has been shown in this process — the pump's poll must cost nothing otherwise. */
let previewShown = false;

/** Called by the adapter when a `show` succeeded, so the poll and both teardowns arm themselves. */
export function markPreviewShown(): void {
	previewShown = true;
}

/** Read by `preview.ts` so a `hide` through the adapter keeps the two in step. */
export function previewIsShown(): boolean {
	return previewShown;
}

/**
 * Order the panel out when the window it floats over is closing. Called from the window store's
 * `destroy`, because a panel left behind sits over an empty desktop with no way back. The owner
 * check keeps a second window's close from closing the first window's preview.
 */
export function previewWindowClosed(
	window: number,
	native: PreviewNative = darwinPreviewNative(),
): void {
	if (!previewShown || window === 0) return;
	try {
		if (native.owner() !== window) return;
		native.hide();
	} catch {
		// A window that closed anyway has nothing left to hide.
	}
}

/**
 * Hide the panel unconditionally because the process is going away. A quit never reached
 * `previewWindowClosed` (that needs a window close) and `previewOwnerCheck` runs on the pump, which
 * `quit()` stops — so the panel, its owner registration and the observer were left to process exit.
 */
export function previewQuit(native: PreviewNative = darwinPreviewNative()): boolean {
	if (!previewShown) return false;
	try {
		native.hide();
	} catch {
		// A panel that never showed has nothing to hide; a refused send is still a quit.
	}
	previewShown = false;
	return true;
}

/**
 * The pump's poll: hides the panel when the window it floats over is gone. A window closed with its
 * own red button never reaches `Platform.destroy`, so this is the only teardown that path gets.
 * Free when no panel was ever shown, which is every app that does not use `crust:preview`.
 */
export function previewOwnerCheck(native: PreviewNative = darwinPreviewNative()): void {
	if (!previewShown) return;
	try {
		native.ownerLive();
	} catch {
		// The panel is AppKit's; a refused read is not the app's failure.
	}
}
