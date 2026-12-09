/**
 * CPU per child from proc_pid_rusage(RUSAGE_INFO_V4) mach ticks via mach_timebase_info (41.7 ns vs 10 ms time -l); ~1 ms polls interpolate at first-frame wall.
 * No per-segment CPU (marks need in-driver reads we do not own); child only, WebKit XPC excluded.   probe-run -c 'bun scripts/perf/startup-cpu-attribution.ts --runs 5'
 */
import { loadavg } from "node:os";
import { dlopen, FFIType, ptr } from "bun:ffi";
import { cac } from "cac";
import {
	BARE_ARM,
	buildAppArm,
	measureArm,
	PRIME_ROUNDS,
	roundLaunches,
} from "./startup-budget-arms.ts";
import type { launch, LaunchOptions } from "./startup-budget-launch.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";
import {
	contaminated,
	maxLoad,
	MIN_RUNS,
	percentile,
	REFUSED_EXIT,
} from "./startup-budget-summary.ts";
export type CpuTime = { userMs: number; sysMs: number };
export type CpuStamp = { atMs: number; userMs: number; sysMs: number };
export type ArmCpu = { sampleMs: number; paint: CpuTime };
export type CpuPair = { round: number; bare: ArmCpu; app: ArmCpu };
export const cpuTotalMs = (t: CpuTime): number => t.userMs + t.sysMs;
const RUSAGE_INFO_V4 = 4,
	RUSAGE_V4_SIZE = 296;
const P = FFIType.ptr,
	I32 = FFIType.i32;
export interface RusageSymbols {
	proc_pid_rusage(pid: number, flavor: number, buffer: Uint8Array): number;
	mach_timebase_info(buffer: Uint8Array): number;
}
export function makeRusageReader(symbols: RusageSymbols) {
	const tb = new Uint8Array(8);
	const tbView = new DataView(tb.buffer);
	const nsPerTick =
		symbols.mach_timebase_info(tb) === 0
			? tbView.getUint32(0, true) / tbView.getUint32(4, true)
			: 1;
	const buffer = new Uint8Array(RUSAGE_V4_SIZE);
	const view = new DataView(buffer.buffer);
	return (pid: number): CpuTime | undefined => {
		if (symbols.proc_pid_rusage(pid, RUSAGE_INFO_V4, buffer) !== 0) return undefined;
		const ms = (offset: number): number =>
			(Number(view.getBigUint64(offset, true)) * nsPerTick) / 1e6;
		return { userMs: ms(16), sysMs: ms(24) };
	};
}
function pidRusageReader(): (pid: number) => CpuTime | undefined {
	const lib = dlopen("libSystem.B.dylib", {
		proc_pid_rusage: { args: [I32, I32, P], returns: I32 },
		mach_timebase_info: { args: [P], returns: I32 },
	});
	const sym = lib.symbols as unknown as {
		proc_pid_rusage: (p: number, f: number, b: number) => number;
		mach_timebase_info: (b: number) => number;
	};
	return makeRusageReader({
		proc_pid_rusage: (p, f, buf) => sym.proc_pid_rusage(p, f, ptr(buf)),
		mach_timebase_info: (buf) => sym.mach_timebase_info(ptr(buf)),
	});
}
export function cpuAtMs(stamps: readonly CpuStamp[], atMs: number): CpuTime {
	if (stamps.length === 0) throw new Error("no rusage stamps");
	let prev: CpuStamp | undefined;
	for (const stamp of stamps) {
		if (atMs <= stamp.atMs) {
			if (prev === undefined) return { userMs: stamp.userMs, sysMs: stamp.sysMs };
			const f = (atMs - prev.atMs) / Math.max(1, stamp.atMs - prev.atMs);
			const mix = (a: number, b: number): number => a + (b - a) * f;
			return { userMs: mix(prev.userMs, stamp.userMs), sysMs: mix(prev.sysMs, stamp.sysMs) };
		}
		prev = stamp;
	}
	return { userMs: prev?.userMs ?? 0, sysMs: prev?.sysMs ?? 0 };
}
export async function runMeasured(cmd: readonly string[], options: LaunchOptions = {}) {
	const started = performance.now();
	const child = Bun.spawn({
		cmd: [...cmd],
		cwd: options.cwd,
		env: { ...process.env, ...options.env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const texts = [child.stdout, child.stderr].map((stream) => new Response(stream).text());
	const stamps: CpuStamp[] = [];
	const read = pidRusageReader();
	let exited = false;
	void child.exited.then(() => (exited = true));
	while (!exited) {
		const t = read(child.pid);
		if (t !== undefined) stamps.push({ atMs: performance.now() - started, ...t });
		await Bun.sleep(1);
	}
	const [[out = "", err = ""], code] = await Promise.all([Promise.all(texts), child.exited]);
	return { run: { code, stdout: out, stderr: err }, stamps };
}
export interface CpuDeps {
	preflight?: () => Promise<void>;
	measureOnce?: typeof measureArm;
}
async function defaultPreflight(): Promise<void> {
	await buildAppArm((await ensurePrebuiltShim(`${import.meta.dir}/../..`)).path);
}
const fail = (message: string): number => (console.error(`startup-cpu: FAIL ${message}`), 1);
export async function measure(runs: number, deps: CpuDeps = {}): Promise<number> {
	if (!Number.isInteger(runs) || runs < MIN_RUNS)
		return fail(`--runs must be an integer >= ${MIN_RUNS}`);
	try {
		await (deps.preflight ?? defaultPreflight)();
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-cpu: REFUSED preflight failed, ${why}`);
		return REFUSED_EXIT;
	}
	const startLoad = loadavg()[0] ?? 0;
	if (contaminated(startLoad, maxLoad())) {
		const loadText = Math.round(startLoad * 100) / 100;
		console.error(`startup-cpu: REFUSED load ${loadText} exceeds ${maxLoad()}, contaminated`);
		return REFUSED_EXIT;
	}
	console.log(`load start: ${Math.round(startLoad * 100) / 100} (ceiling ${maxLoad()})`);
	const measureOnce = deps.measureOnce ?? measureArm;
	const pairs: CpuPair[] = [];
	const measuredStack: Awaited<ReturnType<typeof runMeasured>>[] = [];
	const timedLaunch: typeof launch = async (cmd, options) => {
		const measured = await runMeasured(cmd, options);
		measuredStack.push(measured);
		return measured.run;
	};
	for (let round = 0; round < runs + PRIME_ROUNDS; round++) {
		const keptRound = round - PRIME_ROUNDS;
		const order =
			Math.max(0, keptRound) % 2 === 0
				? (["app", "bare"] as const)
				: (["bare", "app"] as const);
		const byArm = new Map<string, ArmCpu>();
		for (const [index, item] of roundLaunches(order, round < PRIME_ROUNDS).entries()) {
			const sample = await measureOnce(
				item.arm,
				`${round}-${index}`,
				Date.now().toString(36),
				BARE_ARM,
				{
					launchFn: timedLaunch,
				},
			);
			const measured = measuredStack.pop();
			if (!item.kept) continue;
			if (measured === undefined) throw new Error("no rusage stamps");
			const paint = cpuAtMs(measured.stamps, sample.totalMs);
			const armCpu: ArmCpu = { sampleMs: sample.totalMs, paint };
			byArm.set(item.arm, armCpu);
			console.log(
				`round ${keptRound} ${item.arm} wall ${sample.totalMs} ms user ${paint.userMs.toFixed(3)} ms sys ${paint.sysMs.toFixed(3)} ms cpu ${cpuTotalMs(paint).toFixed(3)} ms ratio ${(cpuTotalMs(paint) / sample.totalMs).toFixed(3)}`,
			);
		}
		if (round < PRIME_ROUNDS) continue;
		const bare = byArm.get("bare");
		const app = byArm.get("app");
		if (!bare || !app) throw new Error(`round ${keptRound} missing an arm`);
		pairs.push({ round: keptRound, bare, app });
	}
	console.log(
		`load end: ${Math.round((loadavg()[0] ?? 0) * 100) / 100} (reported, never judged)`,
	);
	const med = (values: readonly number[]): number => percentile(values, 0.5);
	const cpuDiff = med(pairs.map((p) => cpuTotalMs(p.app.paint) - cpuTotalMs(p.bare.paint)));
	const wallDiff = med(pairs.map((p) => p.app.sampleMs - p.bare.sampleMs));
	const kind = wallDiff <= 0 ? "inconclusive" : cpuDiff >= wallDiff / 2 ? "CPU" : "wait";
	console.log(
		`median cpu bare ${med(pairs.map((p) => cpuTotalMs(p.bare.paint))).toFixed(3)} ms app ${med(pairs.map((p) => cpuTotalMs(p.app.paint))).toFixed(3)} ms paired difference ${cpuDiff.toFixed(3)} ms over ${pairs.length} pairs\nmedian wall paired difference ${wallDiff} ms\nverdict: ${kind}, median CPU difference ${cpuDiff.toFixed(3)} ms against median wall difference ${wallDiff} ms`,
	);
	return 0;
}
if (import.meta.main) {
	const cli = cac("startup-cpu-attribution");
	cli.option("--runs <n>", `kept rounds per arm (min ${MIN_RUNS})`, {
		default: String(MIN_RUNS),
	});
	cli.help();
	const parsed = cli.parse();
	process.exitCode = await measure(Number(parsed.options.runs)).catch((error: unknown) =>
		fail(error instanceof Error ? error.message : String(error)),
	);
}
