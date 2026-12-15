import { invalidateNavigation, invalidateNavigationInstance } from "@/plugins/navigation-listeners";
import { WindowAdapterError, type WindowNative } from "@/plugins/window";
import { releaseBrowserOwner } from "../browser-owner-registry.ts";
import { bridgeDocumentBase, resolveBridgeDocument } from "../document-base.ts";
import { holdRegistry } from "./occlusion.ts";
import { shim } from "./shim-instance.ts";
import { cstr, S } from "./objc.ts";
import type { DarwinPlatform } from "./platform.ts";
import { windowChromeAdapter } from "./window-chrome-adapter.ts";
import { windowStateAdapter } from "./window-state-adapter.ts";

// --- window adapter --------------------------------------------------------

/**
 * The snapshot unit, resolved on the first capture: it carries the page-render table and its
 * readback, none of which a window needs while it is merely open.
 */
function captureSnapshot(): typeof import("./snapshot.ts") {
	return require("./snapshot.ts") as typeof import("./snapshot.ts");
}

/**
 * The native half of `crust:window` on macOS, built on the `DarwinPlatform` the runtime attached because the labels and `NSWindow *` pointers already live there. `close` goes through `platform.destroy`, the same prune-and-release path quit and app teardown use; `isOpen` reads the measured liveness rule, never raw `-windowNumber` (a closed window keeps its device number and a minimised one is open but not visible).
 * `focus` activates at most once per process through `DarwinPlatform.activateOnce`, so switching does not make the Dock icon jump. `create` is `DarwinPlatform.createWindow` and nothing else: the adapter adds only the two facts that method cannot know, live label or stale closed one, and what the app's document is, both read from the platform. Every selector is in `PREFLIGHT`, so a system that cannot do this fails `start()` by name instead of aborting.
 */
export function darwinWindowAdapter(platform: DarwinPlatform): WindowNative {
	const require = (label: string): number => {
		const win = platform.nativeWindow(label);
		if (win === undefined) {
			throw new WindowAdapterError(
				"unknown-window",
				`crust: no window labelled ${JSON.stringify(label)}`,
			);
		}
		return win;
	};

	/**
	 * The app's own document, as an absolute base URL. A tracked foreign window is not a base: the
	 * plugin appends the document token before this resolution, so inheriting its origin would hand
	 * that credential to the foreign host. See `document-base.ts` for the shared rule.
	 */
	const documentBase = (): URL =>
		bridgeDocumentBase(platform.windowLabels().map((label) => platform.windowUrl(label)));

	/** Absolute URLs load as given; a relative one joins the app's bridge document. */
	const resolveDocument = (url: string | undefined): string =>
		resolveBridgeDocument(url, documentBase);

	/**
	 * The webview a label names, for `capture`. A label whose window is gone is the same refusal the
	 * other sends give rather than a picture of whichever view came first.
	 */
	const webview = (label: string): number => {
		const view = platform.webview(label);
		if (view === undefined || view === 0) {
			throw new WindowAdapterError(
				"unknown-window",
				`crust: no open window labelled ${JSON.stringify(label)} to capture`,
			);
		}
		return view;
	};

	return {
		// Geometry, level and the three toggles, each on the same `require`, so an
		// unknown label refuses there too.
		...windowStateAdapter(require),
		// The title bar, the opacity and the pointer, on the same `require`.
		...windowChromeAdapter(require),
		// The page's own render, as base64 PNG: async because WebKit answers through a
		// completion handler, and never a screenshot of the display. The snapshot unit loads on
		// the first capture rather than at launch, since no window needs it to open.
		capture: (label, options) =>
			captureSnapshot().takeSnapshot(webview(label), undefined, undefined, options),
		/**
		 * One `platform.window(label)` answers both questions: a handle means a live window and is refused, `undefined` means absent *or* closed and the call has already pruned the closed entry, which stops `createWindow` refusing a label nobody can see in `list`. The live case throws before any release.
		 */
		create(options): { label: string } {
			const live = platform.window(options.label);
			if (live !== undefined) {
				throw new WindowAdapterError(
					"duplicate-label",
					`crust: a window labelled ${JSON.stringify(options.label)} is already open`,
				);
			}
			return platform.createWindow({ ...options, url: resolveDocument(options.url) });
		},
		close(label: string): void {
			const win = require(label);
			// A hold on this window's webview must not outlive it: the owners send no restore
			// while another holder remains, so a leaked hold would leave the private SPI off.
			const view = platform.webview(label);
			if (view !== undefined && view !== 0) holdRegistry.releaseView(view);
			holdRegistry.release(label);
			// Instance-scoped state dies with the window: no stale delegate, no orphan surface, and
			// a window recreated under this label starts with both fresh.
			invalidateNavigation(label);
			if (view !== undefined && view !== 0) invalidateNavigationInstance(view);
			releaseBrowserOwner(win);
			// A page-facing close must take the same prune-and-release path as quit and app teardown.
			// A direct -close here skipped the store's prune and balancing release.
			platform.destroy(label);
		},

		focus(label: string): void {
			S.v1(require(label), "makeKeyAndOrderFront:", 0);
			platform.activateOnce();
		},

		/**
		 * The title is built and applied inside `shim_window_set_title`, because
		 * a short ASCII NSString is a tagged pointer and cannot be marshalled
		 * through bun:ffi. The applied title is read back, so a silent no-op
		 * becomes an error rather than a success.
		 */
		setTitle(label: string, title: string): void {
			const win = require(label);
			shim().symbols.shim_window_set_title(win, cstr(title));
			const applied = String(shim().symbols.shim_window_title_utf8(win) ?? "");
			if (applied !== title) {
				throw new WindowAdapterError(
					"handler-error",
					`crust: window ${JSON.stringify(label)} title applied as ${JSON.stringify(applied)}`,
				);
			}
		},

		list(): string[] {
			return platform.windowLabels();
		},

		isOpen(label: string): boolean {
			const number = platform.windowNumber(label);
			if (number === undefined) {
				throw new WindowAdapterError(
					"unknown-window",
					`crust: no window labelled ${JSON.stringify(label)}`,
				);
			}
			return number !== 0;
		},
	};
}
