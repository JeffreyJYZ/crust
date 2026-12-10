/**
 * Typed wrapper for `occlusion.c`: coverage of a screen rect by other apps' normal-layer windows, the
 * WindowServer's own front-to-back order for this process's window, and the main display bounds.
 * Used as a guard before and after a visible run, so an occluded window is refused instead of timed
 * as if it were presenting at 60 Hz.
 */
import { cc, FFIType, ptr } from "bun:ffi";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import source from "./occlusion.c" with { type: "text" };

interface VisionNative {
	vision_visible_fraction: (
		x: number,
		y: number,
		w: number,
		h: number,
	) => number;
	vision_pid_uncovered: (
		pid: number,
		x: number,
		y: number,
		w: number,
		h: number,
	) => number;
	vision_display: (out: number) => number;
}

let table: VisionNative | undefined;

function native(): VisionNative {
	if (table) return table;
	const path = join(mkdtempSync(join(tmpdir(), "crust-vision-")), "occlusion.c");
	writeFileSync(path, source);
	table = cc({
		source: path,
		flags: ["-framework", "CoreGraphics", "-framework", "CoreFoundation"],
		symbols: {
			vision_visible_fraction: {
				args: [FFIType.f64, FFIType.f64, FFIType.f64, FFIType.f64],
				returns: FFIType.f64,
			},
			vision_pid_uncovered: {
				args: [FFIType.i32, FFIType.f64, FFIType.f64, FFIType.f64, FFIType.f64],
				returns: FFIType.f64,
			},
			vision_display: { args: [FFIType.ptr], returns: FFIType.i32 },
		},
	}).symbols as unknown as VisionNative;
	return table;
}

/** Uncovered fraction of a screen rect in points, or -1 when the window list was unreadable. */
export function visibleFraction(
	x: number,
	y: number,
	w: number,
	h: number,
): number {
	return native().vision_visible_fraction(x, y, w, h);
}

/**
 * Uncovered fraction counting only windows listed above this process's own window, or -1 when this
 * process has no normal-layer window on screen. This is the direct answer to "is our window in front".
 */
export function ownUncovered(
	pid: number,
	x: number,
	y: number,
	w: number,
	h: number,
): number {
	return native().vision_pid_uncovered(pid, x, y, w, h);
}

export interface Display {
	x: number;
	y: number;
	width: number;
	height: number;
}

export function displayBounds(): Display | null {
	const buffer = new Float64Array(4);
	if (native().vision_display(ptr(buffer) as never) !== 1) return null;
	return {
		x: buffer[0] as number,
		y: buffer[1] as number,
		width: buffer[2] as number,
		height: buffer[3] as number,
	};
}
