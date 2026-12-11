/**
 * The window frame the design is judged on: crust's own two captures, composited.
 *
 * `window.capture` snapshots the chrome's WKWebView and cannot see a native sibling, and the
 * surface is exactly that sibling, so the window's picture is the bar over the chrome's empty
 * background. `browser.capture` is the surface's own render, whose height is the window's minus
 * the header's. Painting it at that offset gives what a person sees, from crust's own captures and
 * with no OS screenshot.
 */

import { downsample, encodePng } from "../perf/scene/webkit/png.ts";
import { decodeRgba } from "../probe-capture-png.ts";

/** Paint the surface under the chrome, answering one PNG of the whole window. */
export function composeWindow(chromePng: Uint8Array, surfacePng: Uint8Array): Uint8Array {
	const chrome = decodeRgba(chromePng);
	const surface = decodeRgba(surfacePng);
	const top = Math.max(0, Math.min(chrome.height, chrome.height - surface.height));
	const out = new Uint8Array(chrome.rgba);
	const width = Math.min(chrome.width, surface.width);
	const rows = Math.min(surface.height, chrome.height - top);
	for (let y = 0; y < rows; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const from = (y * surface.width + x) * 4;
			const to = ((y + top) * chrome.width + x) * 4;
			out[to] = surface.rgba[from] ?? 0;
			out[to + 1] = surface.rgba[from + 1] ?? 0;
			out[to + 2] = surface.rgba[from + 2] ?? 0;
			out[to + 3] = 255;
		}
	}
	// A retina capture halved once keeps the frame readable without a megabyte-sized file.
	const factor = chrome.width > 1600 ? 2 : 1;
	return encodePng(downsample(out, chrome.width, chrome.height, factor));
}
