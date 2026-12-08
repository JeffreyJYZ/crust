/**
 * The slice of a window registry the Darwin platform drives, plus the close verb the shared `Platform`
 * seam needs. Split from `platform.ts` so that file stays under the line cap; the default wraps the
 * real `WindowRegistry`, and a test injects a fake with the same shape without starting AppKit.
 */
import type { WindowHandle } from "@/app.ts";
import { S } from "./objc.ts";
import { previewPending } from "./preview-state.ts";
import { type NativeWindowPointers, WindowRegistry } from "./windows.ts";

/** Everything `DarwinPlatform` asks of its windows, including closing exactly one of them. */
export interface DarwinWindowStore {
	has(label: string): boolean;
	track(handle: WindowHandle, pointers: NativeWindowPointers): void;
	handle(label: string): WindowHandle | undefined;
	labels(): string[];
	url(label: string): string | undefined;
	native(label: string): number | undefined;
	webview(label: string): number | undefined;
	number(label: string): number | undefined;
	destroy(label: string): void;
}

/**
 * The real store. `-close` orders the window out and removes it from `-[NSApplication windows]`;
 * the registry's own liveness read then prunes the label, so `window()` and `windowLabels()` both
 * forget it and the label can be created again. The explicit `handle(label)` forces that prune now
 * instead of waiting for the next caller.
 */
/** A close-time drain for the C tables, injected so `window-store.ts` stays free of the units. */
export interface WindowStoreDrains {
	/** Every in-flight capture whose webview is the one closing. */
	snapshot?: () => boolean;
	/** Every in-flight search whose webview is the one closing. */
	find?: () => boolean;
	/** Every in-flight download whose webview is the one closing. */
	downloads?: () => boolean;
}

/**
 * The close-time C drains, resolved on first close: they name the find, snapshot and download
 * units, none of which an open window needs, so a launch that never closes one never loads them.
 */
export function lazyCloseDrains(): WindowStoreDrains {
	const load = (): typeof import("./quit-drains.ts") => require("./quit-drains.ts");
	return {
		get snapshot() {
			return load().CLOSE_DRAINS.snapshot;
		},
		get find() {
			return load().CLOSE_DRAINS.find;
		},
		get downloads() {
			return load().CLOSE_DRAINS.downloads;
		},
	};
}

export function createWindowStore(
	app: () => number,
	drains: WindowStoreDrains = lazyCloseDrains(),
): DarwinWindowStore {
	const registry = new WindowRegistry(app);
	return {
		has: (label) => registry.has(label),
		track: (handle, pointers) => registry.track(handle, pointers),
		handle: (label) => registry.handle(label),
		labels: () => registry.labels(),
		url: (label) => registry.url(label),
		native: (label) => registry.native(label),
		webview: (label) => registry.webview(label),
		number: (label) => registry.number(label),
		destroy(label) {
			const win = registry.native(label);
			if (win === undefined) return;
			// A preview panel floats over a specific window and is its own window, so it has to be
			// ordered out before that window closes or it is left over an empty desktop.
			if (previewPending()) require("./preview.ts").previewWindowClosed(win);
			S.v0(win, "close");
			// Prune first, so no reader can see the closed entry, then drop the last reference: the
			// registry holds the only one (`setReleasedWhenClosed: 0` only keeps the object
			// addressable while the liveness read needs it), so without this every closed window
			// stayed alive until process exit (L2).
			registry.handle(label);
			releaseClosed(win);
			// This webview is gone, so a completion queued against it will never be delivered: the
			// same drain a quit does, reachable from a window close. Without it an entry waits for
			// the next quit, which is a whole leaked table in a long-running app.
			drainOnClose(drains);
		},
	};
}

/** One close frees every table: the units are process-wide, so a close is as final as a quit. */
function releaseClosed(win: number): void {
	// `setReleasedWhenClosed: 0` keeps the object addressable so the liveness read can see the close;
	// the registry holds the only reference, so this is the last one. Guarded, because a window the OS
	// already tore down is not an error.
	try {
		S.v0(win, "release");
	} catch {
		// A window that closed itself is already gone.
	}
}

function drainOnClose(drains: WindowStoreDrains): void {
	for (const drain of [drains.snapshot, drains.find, drains.downloads]) {
		if (drain === undefined) continue;
		try {
			drain();
		} catch {
			// A unit that never loaded has nothing outstanding.
		}
	}
}
