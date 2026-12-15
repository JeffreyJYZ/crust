/**
 * Build the window with `initWithContentRect:` on the C stack (a bare `[[NSWindow alloc] init]` aborts from AppKit's event thread), add the webview, pin it with Auto Layout, order front, then load the URL inside C.
 * Kept away from `DarwinPlatform` so construction and tracking read separately; activation is passed in because it is the one platform fact this needs, and it is already decided by `app.activate`.
 */
import type { WindowOptions } from "@/app.ts";
import type { WindowMaterial } from "@/config";
import { type Activation, activateForWindow, appkitRaiseSends } from "./activation.ts";
import { installContentWorldBridge } from "./content-world.ts";
import { devInspectEnabled } from "./devtools.ts";
import { reportWindowState } from "./launch-report.ts";
import { shim } from "./shim-instance.ts";
import { installWindowMediaCapture } from "./media-capture.ts";
import { withWindowCleanup } from "./window-cleanup.ts";
import { cls, cstr, ptrValue, S } from "./objc.ts";
import { webviewConfiguration } from "./webview-configuration.ts";
import { createActivation, raiseWindow, windowOrderSends } from "./window-order.ts";
import type { NativeWindowPointers } from "./windows.ts";

/** `minHeight` and `material` are validated on the config window but `WindowOptions` has not caught up. */
type MaterialOptions = WindowOptions & {
	minHeight?: number;
	material?: WindowMaterial;
};
/**
 * Effective create size and minimums. Clamping here keeps a window from opening smaller than the
 * size the user can later drag it back to; zero is AppKit's "no minimum" for either dimension.
 */
export function windowSize(
	options: MaterialOptions,
	fallback: { width: number; height: number },
): { width: number; height: number; minWidth: number; minHeight: number } {
	const minWidth = options.minWidth ?? 0;
	const minHeight = options.minHeight ?? 0;
	return {
		width: Math.max(options.width ?? fallback.width, minWidth),
		height: Math.max(options.height ?? fallback.height, minHeight),
		minWidth,
		minHeight,
	};
}

import { collectionBehavior } from "./window-behavior.ts";

export { collectionBehavior } from "./window-behavior.ts";

export function createNativeWindow(
	label: string,
	options: MaterialOptions,
	activation: Activation,
	/** `security.microphone`: whether this app may answer a capture request with grant. */
	microphone = false,
	/** Runs between the navigation and the raise: the launch finish and bar install, once. */
	beforeShow?: () => void,
): NativeWindowPointers {
	const { width, height, minWidth, minHeight } = windowSize(options, {
		width: 1100,
		height: 760,
	});
	const material = options.material;
	if (material && material !== "none" && material !== "vibrancy") {
		throw new Error(`window material "${material}" is not available on macOS`);
	}
	// titled(1) | closable(2) | miniaturizable(4) | resizable(8); a material also needs the
	// full-size content mask (1 << 15) so the effect view reaches under the titlebar.
	const style = 15n | (material ? 32768n : 0n);
	const win = Number(shim().symbols.shim_window_new(120, 120, width, height, style, 2n, 0));
	if (!win) throw new Error("shim_window_new returned null");
	// The platform tracks this window only after the function returns. Every step below, including
	// the raise, runs inside the boundary, so a throw cannot leave a visible untracked NSWindow.
	return withWindowCleanup(win, () => {
		// Both minimums were validated and carried but were read by nobody until this landed. Zero
		// means "no constraint", so setting it for an unset dimension leaves the old behaviour intact.
		if (minWidth || minHeight) {
			shim().symbols.shim_window_set_min_size(win, minWidth, minHeight);
		}

		// A closed window must stay addressable: `-close` does not release it,
		// and the liveness read afterwards needs the object alive. Released, the
		// pointer would dangle and the next guarded send would fault.
		S.vb1(win, "setReleasedWhenClosed:", 0);

		// The webview is built from the app's one `WKWebViewConfiguration`, not from
		// `[[WKWebView alloc] init]`: that object is the only place a `WKURLSchemeHandler` can be
		// registered, and WebKit copies it here, so a handler added after this call never reaches
		// this webview. The frame is zero and Auto Layout owns the size, exactly as `-init` left it.
		const web = ptrValue(
			shim().symbols.shim_webview_new(webviewConfiguration(), 0, 0),
			"-[WKWebView initWithFrame:configuration:]",
		);
		if (!web) throw new Error("-[WKWebView initWithFrame:configuration:] returned null");
		// The first click on a window that is not key is otherwise swallowed. The app's page
		// webview is a WKWebView, so the class-level IMP is the one the surface webview shares.
		shim().symbols.shim_install_accepts_first_mouse(cls("WKWebView"));
		if (material) {
			// Without drawsBackground=NO WebKit paints over the effect view, so a material that was
			// inserted but never shows is worse than no material at all.
			shim().symbols.shim_webview_set_draws_background(web, 0);
		}
		// DevTools is a dev-only surface: the C gate is the env flag, which only `crust dev` sets.
		if (devInspectEnabled()) shim().symbols.shim_webview_enable_devtools(web);
		// Installed on every window: an app without the opt-in denies capture rather than letting
		// WebKit ask TCC for a microphone it declared no purpose for (that terminates the process).
		installWindowMediaCapture(web, microphone);

		const content = S.p0(win, "contentView");
		if (!content) throw new Error("-[NSWindow contentView] returned null");
		S.v1(content, "addSubview:", web);
		// `initWithFrame:configuration:` returned +1 and `addSubview:` retains it, so this drops
		// the original owned reference. The pointer stays live: the content view owns one now.
		S.v0(web, "release");
		// Layer-backed content. Without this a window's backing can be torn down when the app
		// resigns active, and the page keeps running while its pixels disappear, measured with
		// a heartbeat page: six invokes arrived while the window was empty.
		S.vb1(content, "setWantsLayer:", 1);
		// The content view keeps its autoresizing behaviour on purpose: the window sizes it, and it has
		// no constraint of its own, so turning that off leaves AppKit with nothing to size it by and it
		// collapses to 0x0 (measured: content 0x0, webview 0x0).
		S.vb1(web, "setTranslatesAutoresizingMaskIntoConstraints:", 0);

		// Four edge pins and nothing else: the webview has no width or height of its own, so its size is
		// the content view's size, and the content view's size is the window's. A fixed width/height pair
		// here instead pins the webview to the size the window opened at, the window then grows while
		// the page stays frozen (measured 2026-11-18: window 1400x840, content and webview 1100x760), which
		// is what "apps can't be resized" looks like from the page. Attributes: 3 top, 4 bottom, 5
		// leading, 6 trailing; relatedBy 0 is equal.
		const constraints: unknown[] = [
			shim().symbols.shim_constraint(web, 5n, 0n, content, 5n, 1, 0),
			shim().symbols.shim_constraint(web, 6n, 0n, content, 6n, 1, 0),
			shim().symbols.shim_constraint(web, 3n, 0n, content, 3n, 1, 0),
			shim().symbols.shim_constraint(web, 4n, 0n, content, 4n, 1, 0),
		];
		for (const raw of constraints) {
			const constraint = ptrValue(raw, "constraintWithItem:");
			if (!constraint) throw new Error("constraintWithItem: returned null");
			S.vb1(constraint, "setActive:", 1);
		}

		if (material) {
			// A full-size content view puts the titlebar under the effect. A material owns the
			// background: it sets opaque=NO and a clear colour, so a `window.setOpacity` call later
			// still fades the whole window while the material stays behind the page.
			S.vb1(win, "setTitlebarAppearsTransparent:", 1);
			if (!Number(shim().symbols.shim_window_set_material(win) ?? 0)) {
				throw new Error("NSVisualEffectView is unavailable on this macOS version");
			}
		}

		// The title is built and applied inside C: a short ASCII NSString is a
		// tagged pointer and cannot be marshalled through bun:ffi.
		if (options.title) {
			shim().symbols.shim_window_set_title(win, cstr(options.title));
			const applied = String(shim().symbols.shim_window_title_utf8(win) ?? "");
			if (applied !== options.title)
				throw new Error(`window title applied as ${JSON.stringify(applied)}`);
		}

		// See `collectionBehavior`: fullscreen-primary, and the window still follows the active Space.
		try {
			S.vq1(win, "setCollectionBehavior:", collectionBehavior());
		} catch {
			// Older systems: the default behaviour is the fallback.
		}

		// A relative URL needs the bridge server, which the platform does not own;
		// only an absolute URL can be handed to NSURL as-is.
		const raw = options.url ?? "/";
		const url = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) ? raw : "about:blank";
		// The bridge token lives in a `WKContentWorld` the page cannot read or patch, and the page's
		// world only gets `window.crustInvoke`. WebKit copies the controller's script list when the
		// webview is created and the load below is the last step, so both scripts are registered before
		// any page script can run. A `crust dev` page carries no token in its URL, it gets
		// `window.__CRUST__` from Vite, so the install refuses there and the fetch path stays in use.
		installContentWorldBridge(web, url);
		const loaded = Number(shim().symbols.shim_webview_load(web, cstr(url)) ?? 0);
		if (!loaded) throw new Error(`shim_webview_load failed for ${url}`);

		// The navigation is out before anything is visible: the launch finish and the bar install
		// run here (a no-op once done) because an empty bar on a visible window is visible. The
		// page cannot run its first script before this returns, so nothing it needs is behind it.
		beforeShow?.();
		// `activate: false` is the passive create: `raiseWindow` skips the key send, and the activation
		// below answers `never` whatever `app.activate` says. Both measurements live in `window-order.ts`.
		raiseWindow(options.activate, windowOrderSends(win));
		// `-activateIgnoringOtherApps:` is the call that lands for a directly-exec'd process, where
		// `-activate` is silently refused; gated on `app.activate` and on `activate: false`.
		activateForWindow(
			createActivation(activation.mode, options.activate),
			activation.once,
			appkitRaiseSends(),
		);

		// A blank window makes these worth printing: its number for `screencapture -l`, whether AppKit
		// thinks it visible, and the collection behaviour and fullscreen bit read from the live window
		// rather than the constant, a page that renders and disappears is otherwise one that never loaded.
		reportWindowState(label, win);
		return { win, web, url };
	});
}
