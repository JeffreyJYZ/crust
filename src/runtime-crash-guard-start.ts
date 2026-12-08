/**
 * The guard's identity source: the start time of a pid, read in-process. A pid is only a number the
 * OS may reuse, so the guard compares this value on every tick and treats a different one as a new
 * process. `ps -p <pid> -o lstart=` answered it by forking and exec'ing a subprocess on the main
 * thread at every launch, and again every 100 ms for the guard's life; the kernel exposes the same
 * number directly. Darwin goes through `proc_pidinfo(PROC_PIDTBSDINFO)`, the call `ps` itself makes,
 * and Linux reads `/proc/<pid>/stat`. Both answer undefined for a pid that is gone, which the guard
 * already reads as "no identity to compare", never as "reused": a process can exit between the
 * liveness check and this read.
 */

import { dlopen, FFIType, ptr } from "bun:ffi";
import { readFileSync } from "node:fs";

/** `PROC_PIDTBSDINFO` from libproc.h: the flavour whose `proc_bsdinfo` carries the start time. */
const PROC_PIDTBSDINFO = 3;
/** `sizeof(struct proc_bsdinfo)`; libproc only appends fields, so another size is an unreadable answer. */
const BSDINFO_SIZE = 136;
/** Field offsets, each answer checked before it is trusted: pbi_pid proves the layout has not moved. */
const OFF_PID = 12;
const OFF_START_SEC = 120;
const OFF_START_USEC = 128;

interface LibProc {
	proc_pidinfo(pid: number, flavor: number, arg: bigint, buffer: number, size: number): number;
}

let libproc: LibProc | undefined;

/** libproc is part of libSystem on darwin, so this resolves an already-loaded library. */
function procPidInfo(): LibProc {
	libproc ??= dlopen("libSystem.B.dylib", {
		proc_pidinfo: {
			args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32],
			returns: FFIType.i32,
		},
	}).symbols as unknown as LibProc;
	return libproc;
}

function darwinStartTime(pid: number): string | undefined {
	const buffer = new Uint8Array(BSDINFO_SIZE);
	let filled: number;
	try {
		filled = procPidInfo().proc_pidinfo(pid, PROC_PIDTBSDINFO, 0n, ptr(buffer), BSDINFO_SIZE);
	} catch {
		// No libproc answer: no identity, not reuse.
		return undefined;
	}
	if (filled !== BSDINFO_SIZE) return undefined;
	const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
	// The pid read back is the layout check: a struct that moved makes this undefined, never wrong.
	if (view.getUint32(OFF_PID, true) !== pid) return undefined;
	const seconds = view.getBigUint64(OFF_START_SEC, true);
	const microseconds = view.getBigUint64(OFF_START_USEC, true);
	if (seconds === 0n) return undefined;
	return `${seconds}.${microseconds}`;
}

function linuxStartTime(pid: number): string | undefined {
	try {
		const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
		// Field 2 is the command in parentheses and may hold spaces, so count from its close.
		const close = stat.lastIndexOf(")");
		if (close < 0) return undefined;
		// Field 3 is the first token after it; starttime is field 22, the 20th here.
		const start = stat
			.slice(close + 1)
			.trimStart()
			.split(" ")[19];
		return start !== undefined && /^\d+$/.test(start) ? start : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The pid's start time as a comparable string, or undefined when it is gone or unreadable. The
 * format is opaque to callers: the parent captures it and the guard only asks whether it changed.
 * A platform with no reader answers undefined, which skips the reuse check exactly as a missing
 * `ps` did.
 */
export function processStartTime(pid: number): string | undefined {
	if (!Number.isInteger(pid) || pid <= 0) return undefined;
	if (process.platform === "darwin") return darwinStartTime(pid);
	if (process.platform === "linux") return linuxStartTime(pid);
	return undefined;
}
