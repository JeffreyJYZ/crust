/** bun:ffi table for the first-show probe. The C unit is startup-first-show-capture.c. */
import { cc, FFIType } from "bun:ffi";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import source from "./startup-first-show-capture.c" with { type: "text" };

export interface FirstShowNative {
	/** 1 when the page's own rAF has set document.title to DONE. */
	first_show_title_done: (web: number) => number;
	/** Window-server pixels into `path` as "W H\n" plus RGBA rows; 1 on success. */
	first_show_capture: (win: number, path: number) => number;
}

let table: FirstShowNative | undefined;

/** Compile the one native unit this probe needs; the shim is loaded separately. */
export function firstShowNative(): FirstShowNative {
	if (table) return table;
	const path = join(mkdtempSync(join(tmpdir(), "crust-first-show-c-")), "capture.c");
	writeFileSync(path, source);
	const P = FFIType.ptr;
	table = cc({
		source: path,
		flags: [
			"-framework",
			"AppKit",
			"-framework",
			"Foundation",
			"-framework",
			"WebKit",
			"-framework",
			"CoreGraphics",
		],
		symbols: {
			first_show_title_done: { args: [P], returns: FFIType.i32 },
			first_show_capture: { args: [P, P], returns: FFIType.i32 },
		},
	}).symbols as unknown as FirstShowNative;
	return table;
}
