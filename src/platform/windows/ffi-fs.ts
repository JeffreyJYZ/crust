/**
 * The `bun:ffi` declarations for the handle-relative filesystem calls in `49_fs_core.c` and
 * `49_fs_ops.c`. Spread into `windowsShimSymbols` so a compiled shim and a prebuilt DLL derive the
 * same `.def` exports from one table (`scripts/build-native/verify.ts`).
 *
 * Handles are HANDLEs, which are pointer-sized: `P` on both sides, never `i64`, because an i64
 * argument arrives as a bigint while every call site here works with plain numbers. Out parameters
 * are pointers to caller-owned typed arrays, so no NT structure crosses by value.
 */
import { FFIType } from "bun:ffi";

const P = FFIType.ptr;
const I32 = FFIType.i32;
const CS = FFIType.cstring;

export const fsSymbols = {
	shim_fs_ready: { args: [], returns: I32 },
	shim_fs_open_root: { args: [CS], returns: P },
	shim_fs_open_child: { args: [P, CS, I32], returns: P },
	shim_fs_open_file: { args: [P, CS, I32], returns: P },
	shim_fs_mkdir: { args: [P, CS], returns: I32 },
	shim_fs_identity: { args: [P, P], returns: I32 },
	shim_fs_is_link: { args: [P, CS], returns: I32 },
	shim_fs_write: { args: [P, P, I32], returns: I32 },
	shim_fs_truncate: { args: [P], returns: I32 },
	shim_fs_unlink: { args: [P, CS, I32], returns: I32 },
	shim_fs_rename: { args: [P, CS, P, CS], returns: I32 },
	shim_fs_children: { args: [P, I32, P, I32, P], returns: I32 },
	shim_fs_close: { args: [P], returns: I32 },
	shim_fs_status: { args: [], returns: I32 },
} as const;
