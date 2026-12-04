/**
 * The one process-wide callback for a browser surface's refused new window. C keeps a single
 * function pointer, so a second JSCallback would never be reached; the surface is found by its
 * webview pointer, and every request is reported to it. The plugin re-checks the URL against
 * `browser.origins` and decides whether the system opener sees it, so the adapter must not gate
 * the report — a foreign popup the app never hears about is the defect this replaces.
 */
import { FFIType, JSCallback, ptr } from "bun:ffi";
import type { BrowserNative } from "./browser-unit.ts";
import type { SurfaceStore } from "./browser-surface.ts";
import { readText } from "./navigation-unit.ts";

const I32 = FFIType.i32;
const P = FFIType.ptr;
const V = FFIType.void;

let sink: JSCallback | undefined;

function callbackPointer(callback: JSCallback): number {
	const raw: unknown = callback.ptr;
	const value = typeof raw === "number" ? raw : typeof raw === "bigint" ? Number(raw) : 0;
	if (value === 0) throw new Error("crust: JSCallback exposed no usable pointer");
	return value;
}

/** Report one new-window request to its surface. The plugin decides what it means. */
export function reportPopup(
	surface: { onPopup?: (url: string) => void },
	url: string,
): void {
	try {
		surface.onPopup?.(url);
	} catch {
		// A page listener that throws must not unwind into AppKit's delegate call.
	}
}

/** Report a refused new window to the surface that asked, and to nobody else. */
export function installPopupChannel(native: BrowserNative, surfaces: SurfaceStore): void {
	if (sink === undefined) {
		sink = new JSCallback(
			(_count: number, web: number) => {
				const surface = surfaces.byWeb(Number(web));
				if (surface === undefined) return 0;
				const url = readText((into) =>
					Number(native.shim_browser_popup_url(ptr(into), into.length) ?? 0),
				);
				reportPopup(surface, url);
				return 0;
			},
			{ args: [I32, P], returns: V },
		);
	}
	native.shim_browser_set_sink(callbackPointer(sink));
}
