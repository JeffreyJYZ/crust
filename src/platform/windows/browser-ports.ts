/**
 * The platform calls the Windows browser adapter makes, injectable so a unit test never compiles C or
 * sends WebView2 a COM call. The real set is built on first use, the same laziness `darwinBrowserAdapter`
 * relies on: merely importing the plugin costs nothing.
 *
 * A surface is a child HWND of the app's window with its own controller, so `open` is three calls
 * (child window, controller, handle) and everything after it addresses the handle `41_surfaces.c`
 * hands out, 0 is the app's own webview, 1 the first surface, and so on.
 */
import { CrustError } from "@/bridge/errors";
import type { BrowserBounds, BrowserInsets, BrowserState } from "@/plugins/browser";
import { activeWindowsPlatform } from "./active-platform.ts";
import type { WindowsShim } from "./backend.ts";
import { windowsOpenerAdapter } from "./opener.ts";

/** A window and the label it was chosen by, so a surface can watch that window later. */
export interface BrowserOwner {
	label: string;
	hwnd: number;
}

/** The text buffer every state read fills; a page title past this is truncated, not refused. */
const TEXT_MAX = 2048;

export interface WindowsBrowserPorts {
	shim(): WindowsShim;
	owner(label?: string): BrowserOwner | undefined;
	windowOpen(label: string): boolean;
	/** Whether that exact `HWND` is still live; a recreated label has a different instance. */
	instanceOpen?(hwnd: number): boolean;
	/** The child window one surface lives in. */
	child(parent: number, bounds: BrowserBounds): number;
	move(child: number, bounds: BrowserBounds): number;
	/** Resolve four margins against the parent's client area; WM_SIZE re-places on resize. */
	insets(child: number, parent: number, insets: BrowserInsets): number;
	/** `ShowWindow`: 1 shown, 0 hidden. Hidden is not drawn and not hit-tested. */
	visible(child: number, visible: boolean): number;
	/** The whole surface: composite, both policies, first load. -1 when WebView2 refused it. */
	surface(child: number, url: string): number;
	/** Point one surface at another allowlisted URL, in place. */
	navigate(handle: number, url: string): boolean;
	/** The `ICoreWebView2` the handle names, so a popup event can be matched to its surface. */
	webPointer(handle: number): number;
	watch(handle: number): boolean;
	refusePopups(handle: number): boolean;
	state(handle: number): BrowserState;
	/** Step one surface back through its own history; false when there is none to step to. */
	goBack(handle: number): boolean;
	goForward(handle: number): boolean;
	opener(url: string): { status: number; reason: string };
	sink(pointer: number): void;
	popupUrl(handle: number): string;
	/** The URI of the NavigationStarting event the sink is deciding, read back during the event. */
	navUrl(handle: number): string;
	/** Tear one surface down: the child window goes, and WM_DESTROY releases the handle. */
	release(child: number): void;
}

function text(read: (dst: Uint8Array) => number): string {
	const buffer = new Uint8Array(TEXT_MAX);
	const length = Number(read(buffer));
	// -1 is the shim's refusal for a URL too long to store. A page must never decide on a prefix: a
	// cut URL can compare against a different host, so this is an error and not an empty string.
	if (length < 0) {
		throw new CrustError(
			"bad-request",
			`browser: the event's URL is longer than ${TEXT_MAX - 1} bytes, so it cannot be reported ` +
				`whole and was refused rather than truncated`,
		);
	}
	if (length === 0) return "";
	if (length > buffer.length - 1) {
		// The shim reports the full length; anything past the buffer is a bug in that contract, not
		// something to clamp silently.
		throw new CrustError(
			"bad-request",
			`browser: the event's URL reported ${length} bytes for a ${buffer.length}-byte buffer`,
		);
	}
	return new TextDecoder().decode(buffer.subarray(0, length));
}

export function realPorts(): WindowsBrowserPorts {
	let live: WindowsShim | undefined;
	const shim = (): WindowsShim => {
		live ??= activeWindowsPlatform()?.shim();
		if (live === undefined) {
			throw new CrustError(
				"bad-request",
				"browser.open: no Windows platform has started, so there is no window to host a surface",
			);
		}
		return live;
	};
	const opener = windowsOpenerAdapter(shim);

	return {
		shim,
		owner: (label) => {
			const platform = activeWindowsPlatform();
			if (platform === undefined) return undefined;
			const labels = platform.windowLabels();
			const chosen = label ?? labels[0];
			if (chosen === undefined) {
				throw new CrustError(
					"bad-request",
					"browser.open: there is no open window to host a surface",
				);
			}
			if (!labels.includes(chosen)) {
				throw new CrustError(
					"bad-request",
					`crust: there is no open window ${JSON.stringify(chosen)}; open windows: ${JSON.stringify(labels)}`,
				);
			}
			const hwnd = platform.nativeWindow(chosen) ?? 0;
			return hwnd === 0 ? undefined : { label: chosen, hwnd };
		},
		windowOpen: (label) => activeWindowsPlatform()?.windowLabels().includes(label) ?? false,
		instanceOpen: (hwnd) => {
			const platform = activeWindowsPlatform();
			if (platform === undefined) return false;
			return platform.windowLabels().some((label) => platform.nativeWindow(label) === hwnd);
		},
		child: (parent, bounds) =>
			Number(
				shim().shim_child_new(
					parent,
					Math.round(bounds.x),
					Math.round(bounds.y),
					Math.round(bounds.width),
					Math.round(bounds.height),
				) ?? 0,
			),
		move: (child, bounds) =>
			Number(
				shim().shim_child_move(
					child,
					Math.round(bounds.x),
					Math.round(bounds.y),
					Math.round(bounds.width),
					Math.round(bounds.height),
				) ?? 0,
			),
		insets: (child, parent, insets) =>
			Number(
				shim().shim_child_set_insets(
					child,
					parent,
					Math.round(insets.top),
					Math.round(insets.right),
					Math.round(insets.bottom),
					Math.round(insets.left),
				) ?? 0,
			),
		visible: (child, visible) =>
			Number(shim().shim_child_set_visible(child, visible ? 1 : 0) ?? 0),
		// The composite installs both policy handlers **before** the first load, so a fast
		// NavigationCompleted cannot land on a surface whose `loading` flag nobody will clear.
		surface: (child, url) =>
			Number(
				shim().shim_browser_surface_new(
					child,
					Buffer.from(`${url}\0`),
					Buffer.from("\0"),
				) ?? 0,
			),
		watch: (handle) => Number(shim().shim_webview_watch(handle) ?? 0) === 1,
		refusePopups: (handle) => Number(shim().shim_webview_refuse_popups(handle) ?? 0) === 1,
		navigate: (handle, url) =>
			Number(shim().shim_webview_navigate(handle, Buffer.from(`${url}\0`)) ?? 0) === 1,
		webPointer: (handle) => Number(shim().shim_webview_handle(handle) ?? 0),
		state: (handle) => ({
			url: text((dst) => shim().shim_webview_url_text(handle, dst, dst.length)),
			title: text((dst) => shim().shim_webview_title_text(handle, dst, dst.length)),
			loading: Number(shim().shim_webview_loading(handle) ?? 0) === 1,
			canGoBack: Number(shim().shim_webview_can_go_back(handle) ?? 0) === 1,
			canGoForward: Number(shim().shim_webview_can_go_forward(handle) ?? 0) === 1,
		}),
		goBack: (handle) => Number(shim().shim_webview_go_back(handle) ?? 0) === 1,
		goForward: (handle) => Number(shim().shim_webview_go_forward(handle) ?? 0) === 1,
		opener: (url) => {
			const outcome = opener.openUrl(url);
			// `external` answers synchronously by contract: a promise here would mean the desktop had
			// not decided yet, and waiting is not a shape the plugin has.
			if (outcome instanceof Promise)
				throw new Error("browser: the opener answered asynchronously");
			return { status: outcome.status, reason: outcome.reason };
		},
		sink: (pointer) => {
			shim().shim_browser_set_sink(pointer);
		},
		popupUrl: (handle) => text((dst) => shim().shim_browser_popup_url(handle, dst, dst.length)),
		navUrl: (handle) => text((dst) => shim().shim_browser_nav_url(handle, dst, dst.length)),
		release: (child) => {
			shim().shim_window_destroy(child);
		},
	};
}
