/** Native table for the Space probe. The C units are sls-native.c and sls-window.c beside this file. */
import { cc, FFIType } from "bun:ffi";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import head from "./sls-native.c" with { type: "text" };
import window from "./sls-window.c" with { type: "text" };

const P = FFIType.ptr;
const I32 = FFIType.i32;
const U64 = FFIType.u64;

/**
 * The seam a fake can stand in for. Every member answers a number, so a test proves the selection
 * rule and the on-screen guard with no SkyLight, no window and no launch.
 */
export interface SlsNative {
	sls_available: () => number;
	sls_display_count: () => number;
	sls_display_current_space: (index: number) => bigint;
	/** How many Spaces one managed display carries. */
	sls_display_space_count: (index: number) => number;
	/** The id of one display's n-th Space; no flat index to guess a run from. */
	sls_display_space_id: (display: number, index: number) => bigint;
	sls_space_in_use: (space: bigint) => number;
	sls_window_space: (win: number) => bigint;
	sls_move_window: (win: number, space: bigint) => number;
	sls_cg_listed: (win: number) => number;
	/** `CGWindowListCopyWindowInfo` optionOnScreenOnly: 1 when a display is showing it. */
	sls_cg_listed_on_screen: (win: number) => number;
	sls_space_window_count: (space: bigint) => number;
}

let table: SlsNative | undefined;

export function slsNative(): SlsNative {
	if (table) return table;
	const path = join(mkdtempSync(join(tmpdir(), "crust-sls-")), "sls.c");
	writeFileSync(path, `${head}\n${window}\n`);
	table = cc({
		source: path,
		flags: [
			"-framework",
			"AppKit",
			"-framework",
			"Foundation",
			"-framework",
			"CoreFoundation",
		],
		symbols: {
			sls_available: { args: [], returns: I32 },
			sls_display_count: { args: [], returns: I32 },
			sls_display_current_space: { args: [I32], returns: FFIType.i64 },
			sls_display_space_count: { args: [I32], returns: I32 },
			sls_display_space_id: { args: [I32, I32], returns: FFIType.i64 },
			sls_space_in_use: { args: [U64], returns: I32 },
			sls_window_space: { args: [P], returns: U64 },
			sls_move_window: { args: [P, U64], returns: I32 },
			sls_cg_listed: { args: [P], returns: I32 },
			sls_cg_listed_on_screen: { args: [P], returns: I32 },
			sls_space_window_count: { args: [U64], returns: I32 },
		},
	}).symbols as unknown as SlsNative;
	return table;
}
