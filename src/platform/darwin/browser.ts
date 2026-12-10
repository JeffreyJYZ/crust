/**
 * The macOS half of `crust:browser`: a second `WKWebView` inside one of the app's windows, above the
 * app's own page and sized by the caller.
 *
 * Three things decide this module's shape.
 * - **Its own configuration.** The app's shared `WKWebViewConfiguration` carries the bridge's user
 *   scripts and the `crust-net` scheme handler; a remote page built from it would receive a bridge
 *   transport on an untrusted origin. `shim_webview_configuration()` alloc-inits a new object on
 *   every call, so `realPorts` asks for a fresh one and never touches `webviewConfiguration()`.
 * - **The capture denial is part of the surface.** `shim/browser_ui.c` installs a
 *   `WKUIDelegate` that denies media capture and refuses every new webview; reusing the app's
 *   capture delegate would clobber the new-window policy, because a webview has exactly one.
 * - **Navigation state is already per webview**, so `state` reuses the navigation unit's reads
 *   rather than growing a second copy of `-URL` / `-title` / `-isLoading`.
 */
import type {
	BrowserAdapter,
	BrowserBounds,
	BrowserCapture,
	BrowserFailure,
	BrowserOpenInput,
	BrowserState,
	BrowserUpdate,
} from "@/plugins/browser";
import { absent, asFailure } from "@/plugins/browser-failures";
import { type BrowserPorts, realPorts, setFrames, setInsets } from "./browser-ports";
import {
	type Surface,
	SurfaceStore,
	releaseSurfacesFor,
	teardown,
	setActiveSurfaces,
} from "./browser-surface";
import { registerBrowserRelease } from "../browser-owner-registry.ts";
import type { BrowserNative } from "./browser-unit";
import { buildDarwinSurface } from "./browser-build.ts";
import { askDecision, decideFor } from "./browser-navigation-policy.ts";
import { readCommands } from "./browser-read-commands.ts";

export { bindBrowserWindows } from "./browser-platform";
export type { BrowserNative } from "./browser-unit";

export function darwinBrowserAdapter(ports?: BrowserPorts): BrowserAdapter {
	const surfaces = new SurfaceStore();
	let live: BrowserPorts | undefined = ports;
	const port = (): BrowserPorts => (live ??= realPorts());
	// The window-close path tears surfaces down now, not on a later browser command.
	registerBrowserRelease((owner) => releaseSurfacesFor(owner, surfaces, port()));
	// Expose the store so other adapters (testing) can resolve a surface label to its webview.
	setActiveSurfaces(surfaces);

	return {
		open(input: BrowserOpenInput): { ok: true; label: string } | BrowserFailure {
			if (surfaces.has(input.label)) {
				return {
					ok: false,
					code: "bad-request",
					message: `browser.open: a surface called ${JSON.stringify(input.label)} is already open`,
				};
			}
			let cleanup: (() => void) | undefined;
			try {
				const surface = buildDarwinSurface(input, port(), surfaces, (fn) => {
					cleanup = fn;
				});
				if ("ok" in surface) {
					// Every explicit refusal is a half-built surface: the cleanup is central so a
					// native throw on the same path cannot skip it.
					try {
						cleanup?.();
					} catch {
						// The original refusal is the answer the page can act on.
					}
					return surface;
				}
				cleanup = undefined;
				surfaces.set(surface);
				return { ok: true, label: input.label };
			} catch (error) {
				try {
					cleanup?.();
				} catch {
					// Same: never replace the failure with a teardown failure.
				}
				return asFailure(error);
			}
		},
		navigate(label: string, url: string): { ok: true; loaded: boolean } | BrowserFailure {
			const surface = surfaces.mine(label, port());
			if ("ok" in surface) return surface;
			if (!askDecision(surface.web, url)) {
				// No load, no navigation error event: the previous page stays exactly as it was.
				return asFailure(
					"browser.navigate: the surface's navigation policy refused this URL",
				);
			}
			try {
				return {
					ok: true,
					loaded: port().load(surface.web, url) === 1,
				};
			} catch (error) {
				return asFailure(error);
			}
		},
		back(label: string): { ok: true; moved: boolean } | BrowserFailure {
			const surface = surfaces.mine(label, port());
			if ("ok" in surface) return surface;
			try {
				return { ok: true, moved: port().navGoBack(surface.web) === 1 };
			} catch (error) {
				return asFailure(error);
			}
		},
		forward(label: string): { ok: true; moved: boolean } | BrowserFailure {
			const surface = surfaces.mine(label, port());
			if ("ok" in surface) return surface;
			try {
				return { ok: true, moved: port().navGoForward(surface.web) === 1 };
			} catch (error) {
				return asFailure(error);
			}
		},
		state(label: string): (BrowserState & { ok: true }) | BrowserFailure | null {
			const surface = surfaces.mine(label, port());
			if ("ok" in surface) return surface;
			try {
				return { ok: true, ...port().navState(surface.web) };
			} catch (error) {
				return asFailure(error);
			}
		},
		setBounds(label: string, bounds: BrowserBounds): { ok: true } | BrowserFailure {
			const surface = surfaces.mine(label, port());
			if ("ok" in surface) return surface;
			try {
				setFrames(port().native, surface.view, surface.web, bounds);
				return { ok: true };
			} catch (error) {
				return asFailure(error);
			}
		},
		update(label: string, patch: BrowserUpdate): { ok: true } | BrowserFailure {
			const surface = surfaces.mine(label, port());
			if ("ok" in surface) return surface;
			try {
				const p = port();
				if (patch.insets) {
					setInsets(
						p.native,
						surface.view,
						surface.web,
						p.contentView(surface.ownerInstance ?? 0),
						patch.insets,
					);
				} else if (patch.bounds) {
					setFrames(p.native, surface.view, surface.web, patch.bounds);
				}
				if (patch.visible !== undefined) {
					p.native.shim_browser_view_set_hidden(surface.view, patch.visible ? 0 : 1);
				}
				return { ok: true };
			} catch (error) {
				return asFailure(error);
			}
		},
		close(label: string): { ok: true; closed: true } | BrowserFailure {
			const surface = surfaces.get(label);
			if (surface === undefined) return absent(label);
			decideFor(surface.web, undefined);
			teardown(surface, port());
			surfaces.delete(label);
			return { ok: true, closed: true };
		},
		...readCommands(surfaces, port),
	};
}
