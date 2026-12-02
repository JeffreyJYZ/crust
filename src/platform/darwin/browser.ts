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
} from "@/plugins/browser";
import { absent, asFailure } from "@/plugins/browser-failures";
import { type BrowserPorts, realPorts, setFrames } from "./browser-ports";
import { type Surface, SurfaceStore, releaseSurfacesFor, teardown } from "./browser-surface";
import { registerBrowserRelease } from "../browser-owner-registry.ts";
import { BROWSER_UI_STATUS, type BrowserNative } from "./browser-unit";
import { installPopupChannel } from "./browser-popup-channel.ts";
import { askDecision, decideFor, installDecisionSink } from "./browser-navigation-policy.ts";
import { readCommands } from "./browser-read-commands.ts";

export { bindBrowserWindows } from "./browser-platform";
export type { BrowserNative } from "./browser-unit";

export function darwinBrowserAdapter(ports?: BrowserPorts): BrowserAdapter {
	const surfaces = new SurfaceStore();
	let live: BrowserPorts | undefined = ports;
	const port = (): BrowserPorts => (live ??= realPorts());
	// The window-close path tears surfaces down now, not on a later browser command.
	registerBrowserRelease((owner) => releaseSurfacesFor(owner, surfaces, port()));

	const build = (
		input: BrowserOpenInput,
		p: BrowserPorts,
		/** Hand the teardown to `open` before the first allocation can throw. */
		keep: (cleanup: () => void) => void,
	): Surface | BrowserFailure => {
		const owner = p.owner(input.owner);
		if (owner === undefined)
			return asFailure("browser.open: no open window to host the surface");
		const web = p.newWebview();
		if (!web) return asFailure("browser.open: WebKit refused a new WKWebView");
		const native = p.native;
		const view = Number(native.shim_browser_view_new() ?? 0);
		if (!view) return asFailure("browser.open: NSView allocation failed");

		// A half-built surface owns a +1 view, webview and configuration just like a live one.
		// Use the same teardown path as `close`, or a refused delegate or load leaks all three.
		const discard = () => {
			decideFor(web, undefined);
			teardown(
				{ label: input.label, web, view, owner: owner.label, ownerInstance: owner.win },
				p,
			);
		};
		keep(discard);
		// A nil content view makes -addSubview: a no-op in C, which answers 0. An invisible surface
		// answered ok is worse than a refusal: tear the half-built surface down and say why.
		if (Number(native.shim_browser_attach(p.contentView(owner.win), view) ?? 0) !== 1) {
			return asFailure("browser.open: the host window refused to attach the surface");
		}
		setFrames(native, view, web, input.bounds);
		p.addWebview(view, web);
		const ui = Number(native.shim_browser_ui_install(web) ?? BROWSER_UI_STATUS.missing);
		if (ui !== BROWSER_UI_STATUS.installed && ui !== BROWSER_UI_STATUS.already)
			return asFailure(`browser.open: the surface's UI delegate was refused (status ${ui})`);
		// The entry check cannot see a redirect or a scripted load. Every commit of this surface
		// now asks the plugin's decision through the navigation delegate's policy method.
		installDecisionSink(p.navNative());
		decideFor(web, input.onNavigate);
		const navigation = p.navInstall(web);
		if (navigation !== 0)
			return asFailure(
				`browser.open: the navigation delegate was refused (status ${navigation})`,
			);
		if (!p.load(web, input.url))
			return asFailure(`browser.open: the surface could not load ${input.url}`);
		installPopupChannel(native, surfaces);
		// The surface is registered by `open` now; a later failure belongs to `close`, not here.
		keep(() => {});
		return {
			label: input.label,
			web,
			view,
			owner: owner.label,
			ownerInstance: owner.win,
			onPopup: input.onPopup,
		};
	};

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
				const surface = build(input, port(), (fn) => {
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
