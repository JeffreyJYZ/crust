/**
 * The windows a platform tracks, and the one measured rule answering whether one is still open. The registry owns nothing but the map: the AppKit object, its webview and the URL it loaded all arrive from `createNativeWindow`.
 */
import type { WindowHandle } from "@/app.ts";
import { shim } from "./shim-instance.ts";
import { S } from "./objc.ts";
import { windowLiveness } from "./liveness.ts";

/** What a native window is, minus the platform's own handle. */
export interface NativeWindowPointers {
	win: number;
	web: number;
	/**
	 * The absolute URL this window was asked to load (`about:blank` when the caller gave a
	 * relative one, which `NSURL` cannot take as-is). Kept because a window created later
	 * resolves a relative URL against the app's document, and this is the only place that
	 * document survives: the bridge URL is the runtime's, never the platform's.
	 */
	url: string;
}

export interface NativeWindow extends NativeWindowPointers {
	handle: WindowHandle;
}

export class WindowRegistry {
	readonly #windows = new Map<string, NativeWindow>();
	/** The `NSApplication *`, so `-isHidden` can be read; 0 before `start()`. */
	readonly #app: () => number;

	constructor(app: () => number) {
		this.#app = app;
	}

	/** Whether this label is tracked at all, open or closed. */
	/**
	 * Whether a label is live. **Prunes like `handle()` and `labels()` do**, because a closed window
	 * stays in the map on purpose: `has()` reading the raw map made it answer "already exists" for a
	 * window `labels()` had just reported gone, so a reopen threw instead of creating (L1). One source
	 * of truth: every reader prunes, and the answer is the same one the list gives.
	 */
	has(label: string): boolean {
		const entry = this.#windows.get(label);
		if (!entry) return false;
		if (!this.#isOpen(entry.win)) {
			this.#windows.delete(label);
			return false;
		}
		return true;
	}

	/** Start tracking a freshly created window. */
	track(handle: WindowHandle, pointers: NativeWindowPointers): void {
		this.#windows.set(handle.label, { handle, ...pointers });
	}

	/**
	 * The absolute URL a tracked window was asked to load, what a later `window.create` resolves a relative URL against. The bridge URL is the runtime's private state (only a dev handshake puts it in `CRUST_BRIDGE_URL` or the temp file at `devHandshakePath()`, neither readable by a built app running from `/`), while the document the app's windows were loaded with is here, absolute and verified by the webview.
	 */
	url(label: string): string | undefined {
		return this.#windows.get(label)?.url;
	}

	/**
	 * Return the handle only while the window is still open. Liveness is `windowLiveness`,
	 * not `-windowNumber` (that rule carries the measurement). A closed window stays
	 * addressable because `setReleasedWhenClosed: 0` was applied at creation, so its
	 * visibility can still be read after the close.
	 */
	handle(label: string): WindowHandle | undefined {
		const entry = this.#windows.get(label);
		if (!entry) return undefined;
		if (!this.#isOpen(entry.win)) {
			this.#windows.delete(label);
			return undefined;
		}
		return entry.handle;
	}

	/**
	 * The labels this platform still tracks, in creation order. A closed window stays in
	 * the map (`setReleasedWhenClosed: 0` keeps it addressable) until `handle(label)`
	 * prunes it, so this is what the platform knows about, not only what is on screen.
	 */
	labels(): string[] {
		// Only windows AppKit still holds. A closed window's native object survives on
		// purpose (the liveness read needs it), so the map alone reports windows that
		// are gone, and a page that closed a window and asked for the list saw it back.
		return [...this.#windows.entries()]
			.filter(([, entry]) => this.#isOpen(entry.win))
			.map(([label]) => label);
	}

	/**
	 * The native `NSWindow *` behind a tracked label; undefined when never created **or already
	 * closed**. `native()` used to hand back the stored pointer with no liveness check, so a caller
	 * holding a number from `nativeWindow()` across a close kept acting on an off-screen window whose
	 * entry every other reader had pruned (K7, same source of truth as `has()`).
	 */
	native(label: string): number | undefined {
		const entry = this.#windows.get(label);
		if (!entry) return undefined;
		if (!this.#isOpen(entry.win)) {
			this.#windows.delete(label);
			return undefined;
		}
		return entry.win;
	}

	/**
	 * The `WKWebView *` behind a tracked label while the window is open. `createNativeWindow`
	 * built it and the registry kept it, so this is the authoritative pointer: a caller that
	 * knows the label reaches its own window's view without walking `-contentView`'s subviews,
	 * which is the only route from a bare window pointer. A closed window is pruned here for
	 * the same reason `handle()` prunes it, its view is no longer anything to act on.
	 */
	webview(label: string): number | undefined {
		const entry = this.#windows.get(label);
		if (!entry) return undefined;
		if (!this.#isOpen(entry.win)) {
			this.#windows.delete(label);
			return undefined;
		}
		return entry.web === 0 ? undefined : entry.web;
	}

	/**
	 * The window's AppKit window device number while it is open, or 0 once it
	 * has closed, the liveness number crust's own contract promises, not the
	 * raw `-windowNumber` (which keeps its value after a close; see
	 * `windowLiveness`). Undefined means the label was never created.
	 */
	number(label: string): number | undefined {
		const entry = this.#windows.get(label);
		if (!entry) return undefined;
		if (!this.#isOpen(entry.win)) return 0;
		return Number(shim().symbols.shim_window_number(entry.win) ?? 0);
	}

	/** Whether AppKit still holds this window open, read the measured way. */
	#isOpen(win: number): boolean {
		const symbols = shim().symbols;
		const app = this.#app();
		// Hiding the app (Cmd+H) orders every window out without closing one, so
		// it must not read as "all windows gone". Before start() there is no app
		// to read -isHidden or -windows from; fail open until there is one.
		let appHidden = false;
		let inAppWindows = !app;
		if (app) {
			try {
				appHidden = S.b0(app, "isHidden");
			} catch {
				appHidden = false;
			}
			// -close removes the window from -[NSApplication windows] at once, so
			// membership is the one read that separates a closed window from one
			// Cmd+H merely ordered out. Without it a closed window reads open.
			inAppWindows = Number(symbols.shim_window_in_app_windows(app, win) ?? 0) === 1;
		}
		return windowLiveness({
			visible: Number(symbols.shim_window_is_visible(win) ?? 0) === 1,
			miniaturized: Number(symbols.shim_window_is_miniaturized(win) ?? 0) === 1,
			appHidden,
			inAppWindows,
		});
	}
}
