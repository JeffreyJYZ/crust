/**
 * The darwin `browser.open` construction: the host view, the webview, both delegates and the first
 * load, in the one order that cannot leak a half-built surface. Split from `browser.ts` so the
 * adapter keeps the command wiring and the file stays under the line cap.
 */
import type { BrowserFailure, BrowserOpenInput } from "@/plugins/browser";
import { asFailure } from "@/plugins/browser-failures";
import { type BrowserPorts, setFrames, setInsets } from "./browser-ports";
import { type Surface, SurfaceStore, teardown } from "./browser-surface";
import { BROWSER_UI_STATUS } from "./browser-unit";
import { installPopupChannel } from "./browser-popup-channel.ts";
import { decideFor, installDecisionSink } from "./browser-navigation-policy.ts";

export function buildDarwinSurface(
	input: BrowserOpenInput,
	p: BrowserPorts,
	surfaces: SurfaceStore,
	/** Hand the teardown to `open` before the first allocation can throw. */
	keep: (cleanup: () => void) => void,
): Surface | BrowserFailure {
	const owner = p.owner(input.owner);
	if (owner === undefined) return asFailure("browser.open: no open window to host the surface");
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
	if (input.insets) {
		setInsets(native, view, web, p.contentView(owner.win), input.insets);
	} else if (input.bounds) {
		setFrames(native, view, web, input.bounds);
	} else {
		return asFailure("browser.open: one of bounds or insets is required");
	}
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
}
