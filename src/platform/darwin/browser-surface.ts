/**
 * The browser surfaces this process has open, and the one rule their teardown follows: a surface's
 * views, its navigation delegate and its map entry go together, so a closed window never leaves one
 * answering a stale title.
 *
 * Surfaces are keyed by the label the page passes and are deliberately **not** in `WindowRegistry`:
 * that map is one window per label, and an overlay inside a window is not a window.
 */
import type { BrowserFailure } from "@/plugins/browser";
import { absent } from "@/plugins/browser-failures";
import type { BrowserPorts } from "./browser-ports";
import { decideFor } from "./browser-navigation-policy.ts";

export interface Surface {
	label: string;
	web: number;
	view: number;
	/** The window label the surface was opened in; retained for messages and compatibility. */
	owner: string;
	/** The `NSWindow *` instance, never the reusable label. */
	ownerInstance?: number;
	onPopup?: (url: string) => void;
}

let liveSurfaces: SurfaceStore | undefined;

export function setActiveSurfaces(store: SurfaceStore): void {
	liveSurfaces = store;
}

export function surfaceWebview(label: string): number | undefined {
	return liveSurfaces?.get(label)?.web;
}

export class SurfaceStore {
	readonly #surfaces = new Map<string, Surface>();

	has(label: string): boolean {
		return this.#surfaces.has(label);
	}

	get(label: string): Surface | undefined {
		return this.#surfaces.get(label);
	}

	all(): Surface[] {
		return [...this.#surfaces.values()];
	}

	set(surface: Surface): void {
		this.#surfaces.set(surface.label, surface);
	}

	delete(label: string): void {
		this.#surfaces.delete(label);
	}

	/** The surface one WKWebView belongs to, for a delegate callback that carries only the view. */
	byWeb(web: number): Surface | undefined {
		for (const surface of this.#surfaces.values()) {
			if (surface.web === web) return surface;
		}
		return undefined;
	}

	/**
	 * This label's surface, or `not-found`, including a surface whose host window has since closed,
	 * which is torn down here rather than answering a title nobody can see.
	 */
	mine(label: string, ports: BrowserPorts): Surface | BrowserFailure {
		const surface = this.#surfaces.get(label);
		if (surface === undefined) return absent(label);
		if (
			ports.windowOpen(surface.owner) &&
			(ports.instanceOpen === undefined ||
				(surface.ownerInstance !== undefined && ports.instanceOpen(surface.ownerInstance)))
		)
			return surface;
		teardown(surface, ports);
		this.#surfaces.delete(label);
		return absent(label);
	}
}

/** Close every surface owned by one native window instance, from the window-close path. */
export function releaseSurfacesFor(owner: string, store: SurfaceStore, ports: BrowserPorts): void {
	for (const surface of store.all()) {
		if (String(surface.ownerInstance ?? surface.owner) !== owner) continue;
		teardown(surface, ports);
		store.delete(surface.label);
	}
}

/** Remove one surface's views and delegates; each step is tolerant of a window that already went. */
export function teardown(surface: Surface, ports: BrowserPorts): void {
	// Every removal route reaches here, so the decision goes with the webview even when the host
	// window released the surface or `mine` found it stale. A reused pointer must not inherit it.
	decideFor(surface.web, undefined);
	// Both delegates were installed with two retains each: the associated-object retain and the
	// +1 from `[cls new]`. Uninstall clears and releases both before the webview itself goes.
	try {
		ports.native.shim_browser_ui_uninstall(surface.web);
	} catch {
		// The delegate may already be gone with a closed window.
	}
	try {
		ports.navUninstall(surface.web);
	} catch {
		// The delegate may already be gone with a closed window.
	}
	try {
		ports.removeWebview(surface.web);
		ports.native.shim_browser_detach(surface.view);
		ports.releaseView(surface.view);
	} catch {
		// A webview already detached by its window is not an error.
	}
}
