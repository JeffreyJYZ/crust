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

export interface SlsNative {
	sls_available: () => number;
	sls_active_space: () => bigint;
	sls_space_count: () => number;
	sls_space_id: (index: number) => bigint;
	sls_window_space: (win: number) => bigint;
	sls_move_window: (win: number, space: bigint) => number;
	sls_cg_listed: (win: number) => number;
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
			sls_active_space: { args: [], returns: U64 },
			sls_space_count: { args: [], returns: I32 },
			sls_space_id: { args: [I32], returns: FFIType.i64 },
			sls_window_space: { args: [P], returns: U64 },
			sls_move_window: { args: [P, U64], returns: I32 },
			sls_cg_listed: { args: [P], returns: I32 },
		},
	}).symbols as unknown as SlsNative;
	return table;
}
