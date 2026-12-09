/**
 * The process's own CPU time from libproc, for processes that record their own marks: the bare
 * floor driver and the startup app fixture both import this, so a mark and its CPU reading come
 * from the same process at the same instant. `proc_pid_rusage(pid, RUSAGE_INFO_V4)` counters are
 * mach ticks, converted through `mach_timebase_info` (125/3 here, 41.7 ns a tick, verified
 * against `/usr/bin/time -l` on a spinning child). A failed read answers undefined, never a
 * stale buffer, and never throws into a mark site. Canonical home is here under `src/` so the
 * gated boot marks in the runtime (loaded through `src/boot-marks.ts`) can record CPU at their boundaries;
 * the perf scripts import this file directly.
 */
import { dlopen, FFIType, ptr } from "bun:ffi";

export interface CpuTime {
	userMs: number;
	sysMs: number;
}

/** One rusage reading: the raw mach ticks beside their converted milliseconds. */
export interface CpuMark {
	userTicks: number;
	sysTicks: number;
	userMs: number;
	sysMs: number;
}

/** The seam a fake can stand in for, so tests prove conversion with no libproc and no launch. */
export interface RusageSymbols {
	proc_pid_rusage(pid: number, flavor: number, buffer: Uint8Array): number;
	mach_timebase_info(buffer: Uint8Array): number;
}

const RUSAGE_INFO_V4 = 4;
const RUSAGE_V4_SIZE = 296;
const P = FFIType.ptr;
const I32 = FFIType.i32;

export function makeRusageReader(symbols: RusageSymbols) {
	const tb = new Uint8Array(8);
	const tbView = new DataView(tb.buffer);
	const nsPerTick =
		symbols.mach_timebase_info(tb) === 0
			? tbView.getUint32(0, true) / tbView.getUint32(4, true)
			: 1;
	const buffer = new Uint8Array(RUSAGE_V4_SIZE);
	const view = new DataView(buffer.buffer);
	const ms = (ticks: bigint): number => (Number(ticks) * nsPerTick) / 1e6;
	return (pid: number): CpuMark | undefined => {
		if (symbols.proc_pid_rusage(pid, RUSAGE_INFO_V4, buffer) !== 0) return undefined;
		const userTicks = view.getBigUint64(16, true);
		const sysTicks = view.getBigUint64(24, true);
		return {
			userTicks: Number(userTicks),
			sysTicks: Number(sysTicks),
			userMs: ms(userTicks),
			sysMs: ms(sysTicks),
		};
	};
}

function libprocSymbols(): RusageSymbols {
	const lib = dlopen("libSystem.B.dylib", {
		proc_pid_rusage: { args: [I32, I32, P], returns: I32 },
		mach_timebase_info: { args: [P], returns: I32 },
	});
	const sym = lib.symbols as unknown as {
		proc_pid_rusage: (p: number, f: number, b: number) => number;
		mach_timebase_info: (b: number) => number;
	};
	return {
		proc_pid_rusage: (p, f, buf) => sym.proc_pid_rusage(p, f, ptr(buf)),
		mach_timebase_info: (buf) => sym.mach_timebase_info(ptr(buf)),
	};
}

let cachedReader: ((pid: number) => CpuMark | undefined) | undefined;
let readerFailed = false;

/**
 * This process's CPU counters right now, or undefined when libproc cannot
 * answer. The reader is darwin-only, so other platforms answer undefined
 * without a dlopen attempt; a failed dlopen is cached too, so a gated launch
 * on a platform without libproc pays the throw once, not once per mark.
 */
export function selfCpuMark(): CpuMark | undefined {
	if (process.platform !== "darwin" || readerFailed) return undefined;
	try {
		cachedReader ??= makeRusageReader(libprocSymbols());
		return cachedReader(process.pid);
	} catch {
		readerFailed = true;
		return undefined;
	}
}
