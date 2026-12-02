/**
 * The one process-wide callback for a browser surface's refused new window. C keeps a single
 * function pointer, so a second JSCallback would never be reached; the surface is found by its
 * webview pointer, and its own decision callback gates the handoff to the system opener.
 */
import { FFIType, JSCallback, ptr } from "bun:ffi";
import { askDecision } from "./browser-navigation-policy.ts";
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
				try {
					// A refused handoff is never passed to the system opener.
					if (askDecision(Number(web), url)) surface.onPopup?.(url);
				} catch {
					// A page listener that throws must not unwind into AppKit's delegate call.
				}
				return 0;
			},
			{ args: [I32, P], returns: V },
		);
	}
	native.shim_browser_set_sink(callbackPointer(sink));
}
