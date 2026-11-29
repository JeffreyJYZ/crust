/** Shared measurement pieces for scripts/probe-shim-codegen.ts. */
import { FFIType } from "bun:ffi";

export const ITERATIONS = 100_000;
export const BATCH = 1_000;
export const PUMP_CALLS = 16; // under the shim's 120-tick startup fail-open window
export const ROUNDS = 6;
export const TICK_NS = 16_000_000; // 60 fps

export const SPEC = {
	shim_cls: { args: [FFIType.ptr], returns: FFIType.ptr },
	shim_sel: { args: [FFIType.ptr], returns: FFIType.ptr },
	shim_cstr_len: { args: [FFIType.ptr], returns: FFIType.i64 },
	shim_mode: { args: [], returns: FFIType.ptr },
	shim_pump: { args: [FFIType.ptr], returns: FFIType.i32 },
} as const;

export type Fn = (...args: unknown[]) => unknown;
export type Closable = { close(): void };
export type Symbols = Record<keyof typeof SPEC, Fn>;
export type Build = { name: string; symbols: Symbols; lib: Closable };
export type Killer = { kill(): void };

/** clang build with a recorded PID and a hard timeout, so nothing survives. */
export async function clang(
	opt: string,
	source: string,
	out: string,
	children: Killer[],
): Promise<void> {
	const child = Bun.spawn(
		[
			"clang",
			opt,
			"-dynamiclib",
			"-undefined",
			"dynamic_lookup",
			"-w",
			"-framework",
			"AppKit",
			"-framework",
			"Foundation",
			"-framework",
			"WebKit",
			"-framework",
			"CoreFoundation",
			source,
			"-o",
			out,
		],
		{ stdout: "pipe", stderr: "pipe" },
	);
	children.push({ kill: () => child.kill() });
	const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	clearTimeout(timer);
	if (code !== 0) throw new Error(`clang ${opt} failed (${code}): ${stdout}\n${stderr}`);
}

function percentile(sorted: Float64Array, p: number): number {
	return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]!;
}

/** Median and p95 of ns/call across batches. Timer cost is /batch calls, negligible. */
export function measure(fn: () => unknown, calls: number, batch: number): Float64Array {
	for (let i = 0; i < batch * 2; i++) fn();
	const samples = new Float64Array(Math.floor(calls / batch));
	for (let s = 0; s < samples.length; s++) {
		const start = Bun.nanoseconds();
		for (let i = 0; i < batch; i++) fn();
		samples[s] = (Bun.nanoseconds() - start) / batch;
	}
	return samples;
}

export function summarise(rounds: Float64Array[]): { median: number; p95: number } {
	const all = new Float64Array(rounds.reduce((n, r) => n + r.length, 0));
	let at = 0;
	for (const round of rounds) for (const v of round) all[at++] = v;
	all.sort();
	return { median: percentile(all, 0.5), p95: percentile(all, 0.95) };
}
