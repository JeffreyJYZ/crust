/**
 * Typed wrapper for `window-shape.c`. Imported by both sides of one visible run: the app calls
 * `shapeWindow()` from its own backend (only the owner of a window can set its level or move it) and
 * the harness reads `refreshHz()` so "dropped" can be counted against the real display period.
 */
import { cc, FFIType, ptr } from "bun:ffi";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import source from "./window-shape.c" with { type: "text" };

interface ShapeNative {
	shape_window: () => number;
	shape_frame: (out: number) => number;
	shape_level: () => number;
	shape_refresh: () => number;
}

let table: ShapeNative | undefined;

function native(): ShapeNative {
	if (table) return table;
	const path = join(mkdtempSync(join(tmpdir(), "crust-shape-")), "window-shape.c");
	writeFileSync(path, source);
	table = cc({
		source: path,
		flags: ["-framework", "AppKit", "-framework", "CoreGraphics"],
		symbols: {
			shape_window: { args: [], returns: FFIType.i32 },
			shape_frame: { args: [FFIType.ptr], returns: FFIType.i32 },
			shape_level: { args: [], returns: FFIType.i64 },
			shape_refresh: { args: [], returns: FFIType.f64 },
		},
	}).symbols as unknown as ShapeNative;
	return table;
}

export interface Frame {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Centre, float and order front. Returns false when the app has no window yet. */
export function shapeWindow(): boolean {
	return native().shape_window() === 1;
}

export function windowFrame(): Frame | null {
	const buffer = new Float64Array(4);
	if (native().shape_frame(ptr(buffer) as never) !== 1) return null;
	return {
		x: buffer[0] as number,
		y: buffer[1] as number,
		width: buffer[2] as number,
		height: buffer[3] as number,
	};
}

export function windowLevel(): number {
	return Number(native().shape_level());
}

export function refreshHz(): number {
	return native().shape_refresh();
}
