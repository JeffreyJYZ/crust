/**
 * The Windows half of `crust:browser`: a second WebView2 controller, in a child window of the app's
 * own window, over the app's page and sized by the caller.
 *
 * Three things decide this module's shape.
 * - **A child window, not a second webview in one.** `CreateCoreWebView2Controller` takes an HWND, so
 *   the overlay is a child of the app window at the caller's rectangle and the controller belongs to
 *   it. Moving the surface is `SetWindowPos`, and the class's WM_SIZE handler resizes the controller
 *, the same path that keeps the app's own page full-window.
 * - **Its own handles.** `41_surfaces.c` keys every call by index, 0 being the app's own webview, so
 *   a surface is addressable without a second window and a close frees only its own slot.
 * - **A refused new window is reported, never opened.** WebView2's NewWindowRequested handler sets
 *   `Handled`, so no popup window appears, and the URL reaches the plugin's origin gate through the
 *   same sink darwin's `WKUIDelegate` uses.
 *
 * There is no picture: WebView2's `CapturePreview` needs an `IStream` implementation this layer does
 * not have, so `capture` answers `not-implemented` naming it rather than a screenshot of the screen.
 */
import type { JSCallback } from "bun:ffi";
import type {
	BrowserAdapter,
	BrowserBounds,
	BrowserCapture,
	BrowserFailure,
	BrowserOpenInput,
	BrowserState,
	BrowserUpdate,
} from "@/plugins/browser";
import { asFailure } from "@/plugins/browser-failures";
import { type Surface, SurfaceStore } from "@/plugins/browser-surfaces";
import { type NotImplemented, notImplemented } from "@/plugins/define";
import { NavigationDecisions, navigationAllowed, navigationChannel } from "./browser-navigation.ts";
import { openWindowsSurface, type WindowsSurface } from "./browser-open.ts";
import { registerBrowserRelease } from "../browser-owner-registry.ts";
import { realPorts, type WindowsBrowserPorts } from "./browser-ports";

export type { WindowsBrowserPorts } from "./browser-ports";
export type { WindowsSurface } from "./browser-open.ts";

export function windowsBrowserAdapter(ports?: WindowsBrowserPorts): BrowserAdapter {
	/** One callback for this adapter: C keeps a single function pointer. */
	let sink: JSCallback | undefined;
	const store = new SurfaceStore<WindowsSurface>();
	const decisions = new NavigationDecisions();
	let live: WindowsBrowserPorts | undefined = ports;
	const port = (): WindowsBrowserPorts => (live ??= realPorts());
	registerBrowserRelease((owner) => store.releaseOwner(owner, releasePort(port(), decisions)));

	/** Install the one sink for refused windows (kind 0) and NavigationStarting (kind 1). */
	const channel = (): void => {
		if (sink !== undefined) return;
		sink = navigationChannel({
			find: (web) =>
				store.values().find((entry) => port().webPointer(entry.web.handle) === web),
			labelOf: (surface) => surface.label,
			urlOf: (kind, surface) =>
				kind === 0
					? port().popupUrl(surface.web.handle)
					: port().navUrl(surface.web.handle),
			decide: (label) => decisions.get(label),
			onPopup: (surface, url) => surface.onPopup?.(url),
			setSink: (pointer) => port().sink(pointer),
		});
	};

	return {
		open(input: BrowserOpenInput): { ok: true; label: string } | BrowserFailure {
			if (store.has(input.label)) {
				return {
					ok: false,
					code: "bad-request",
					message: `browser.open: a surface called ${JSON.stringify(input.label)} is already open`,
				};
			}
			return openWindowsSurface(input, { port, store, decisions, channel });
		},
		navigate(label: string, url: string): { ok: true; loaded: boolean } | BrowserFailure {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			try {
				// The same decision the native NavigationStarting event uses. A refused target is
				// never handed to WebView2: the surface stays on its previous URL, silently.
				if (!navigationAllowed(decisions.get(label), url))
					return { ok: true, loaded: false };
				return {
					ok: true,
					loaded: port().navigate(surface.web.handle, url),
				};
			} catch (error) {
				return asFailure(error);
			}
		},
		back(label: string): { ok: true; moved: boolean } | BrowserFailure {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			try {
				return { ok: true, moved: port().goBack(surface.web.handle) };
			} catch (error) {
				return asFailure(error);
			}
		},
		forward(label: string): { ok: true; moved: boolean } | BrowserFailure {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			try {
				return { ok: true, moved: port().goForward(surface.web.handle) };
			} catch (error) {
				return asFailure(error);
			}
		},
		state(label: string): (BrowserState & { ok: true }) | BrowserFailure | null {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			try {
				return { ok: true, ...port().state(surface.web.handle) };
			} catch (error) {
				return asFailure(error);
			}
		},
		setBounds(label: string, bounds: BrowserBounds): { ok: true } | BrowserFailure {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			try {
				// WM_SIZE resizes the controller to the new client area, so one call moves both.
				if (port().move(surface.web.child, bounds) !== 1) {
					return asFailure(new Error("browser.setBounds: Win32 refused the move"));
				}
				return { ok: true };
			} catch (error) {
				return asFailure(error);
			}
		},
		update(label: string, patch: BrowserUpdate): { ok: true } | BrowserFailure {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			try {
				const p = port();
				if (patch.insets) {
					const owner = p.owner(surface.owner);
					if (owner === undefined)
						return {
							ok: false,
							code: "not-found",
							message: "browser: the host window closed",
						};
					if (p.insets(surface.web.child, owner.hwnd, patch.insets) !== 1)
						return asFailure(
							new Error("browser.update: Win32 refused the surface insets"),
						);
				} else if (patch.bounds) {
					if (p.move(surface.web.child, patch.bounds) !== 1)
						return asFailure(new Error("browser.update: Win32 refused the move"));
				}
				if (patch.visible !== undefined) p.visible(surface.web.child, patch.visible);
				return { ok: true };
			} catch (error) {
				return asFailure(error);
			}
		},
		close(label: string): { ok: true; closed: true } | BrowserFailure {
			return store.close(label, releasePort(port(), decisions));
		},
		async capture(
			label: string,
		): Promise<(BrowserCapture & { ok: true }) | BrowserFailure | NotImplemented> {
			const surface = store.mine(label, releasePort(port(), decisions));
			if ("ok" in surface) return surface;
			return notImplemented(
				"browser.capture needs the surface's own render, and WebView2's CapturePreview wants an " +
					"IStream this layer does not implement",
				"ICoreWebView2::CapturePreview",
			);
		},
		external(url: string): { opened: boolean; reason?: string } {
			try {
				const outcome = port().opener(url);
				return outcome.status === 0
					? { opened: true }
					: { opened: false, reason: outcome.reason };
			} catch (error) {
				return { opened: false, reason: asFailure(error).message };
			}
		},
	};
}

/** The store's teardown, as a value so both `mine` and `close` share one release path. */
function releasePort(ports: WindowsBrowserPorts, decisions: NavigationDecisions) {
	return {
		windowOpen: (label: string) => ports.windowOpen(label),
		instanceOpen: (instance: number) => ports.instanceOpen?.(instance) ?? true,
		release: (surface: Surface<WindowsSurface>) => {
			decisions.delete(surface.label);
			ports.release(surface.web.child);
		},
	};
}
