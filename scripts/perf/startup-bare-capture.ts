/**
 * The bare probe's visibility evidence: the page an arm loads and a copy of the
 * window server's own pixels, so "it painted" is judged on what a person sees.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ptr } from "bun:ffi";
import { PAGE } from "./startup-bare-arms.ts";
import { firstShowNative } from "./startup-first-show-native.ts";
import { FIRST_SHOW_PAGE, summarizeRaw } from "./startup-first-show-pixels.ts";

export interface MeasureOptions {
	/** Copy the window server's pixels after first paint and summarize them. */
	capture?: boolean;
	/** Load the styled page instead of the plain anchor page, so a white capture is a failure. */
	styled?: boolean;
}

/** The anchor page by default; the styled one when the capture must tell white from content. */
export function barePage(styled = false): string {
	return styled ? FIRST_SHOW_PAGE : PAGE;
}

/** What a capture summarizes to: the pixel summary, or undefined when the copy failed. */
export type BarePixels = ReturnType<typeof summarizeRaw>;

/** Read the window's composited pixels once and summarize them; undefined if the copy failed. */
export function capturePixels(windowHandle: number): BarePixels {
	const dir = mkdtempSync(join(tmpdir(), "crust-bare-pixels-"));
	try {
		const raw = join(dir, "pixels.raw");
		const path = new TextEncoder().encode(`${raw}\0`);
		if (firstShowNative().first_show_capture(windowHandle, ptr(path)) !== 1) return undefined;
		return summarizeRaw(raw);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
