/**
 * Startup CPU attribution: the budget's bare and app arms, each spawned under `/usr/bin/time -l` so
 * the child's rusage (user plus sys) sits beside its real time. The budget's wall clock cannot say
 * whether the app arm's extra ~18 ms is CPU crust consumed or time spent waiting; this pairs the
 * arms per round and reads the median CPU difference against the median real difference. Staging,
 * priming and rotation match `startup-budget.ts`; arm definitions are imported, never copied, and
 * the budget's `measureArm` launchFn seam wraps the identical command in `/usr/bin/time -l`.
 *   probe-run -c 'bun scripts/perf/startup-cpu-attribution.ts --runs 5'   (from the repo root)
 * Limits: time -l prints 0.01 s units so rounds quantize to 10 ms and only medians carry the
 * verdict, and rusage covers the child plus children it waited for while WebKit XPC services come
 * from launchd, so their CPU is in neither total. Exits mirror the budget (2 refused, 1 failed).
 */
import { loadavg } from "node:os";
import { resolve } from "node:path";
import { cac } from "cac";
import {
	BARE_ARM,
	buildAppArm,
	measureArm,
	PRIME_ROUNDS,
	roundLaunches,
	shimRoute,
	type BudgetArm,
} from "./startup-budget-arms.ts";
import { launch, type Launch, type LaunchOptions } from "./startup-budget-launch.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";
import {
	contaminated,
	maxLoad,
	MIN_RUNS,
	percentile,
	REFUSED_EXIT,
	type ShimRoutes,
	unshippedArms,
} from "./startup-budget-summary.ts";

export type TimeSample = { realMs: number; userMs: number; sysMs: number };
export type CpuPair = { round: number; bare: TimeSample; app: TimeSample };

const ROTATION = [
	["app", "bare"],
	["bare", "app"],
] as const;
const TIME_LINE = /^\s*([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys\s*$/m;

// Parses the summary time -l prints even when the child failed; the exit code stays with the launch.
export function parseTimeL(stderr: string): TimeSample {
	const match = TIME_LINE.exec(stderr);
	if (match === null) throw new Error("no time -l summary in child stderr");
	const ms = (text: string | undefined): number => Math.round(Number(text ?? "0") * 1000);
	return { realMs: ms(match[1]), userMs: ms(match[2]), sysMs: ms(match[3]) };
}

export const cpuTotalMs = (t: TimeSample): number => t.userMs + t.sysMs;
export const cpuRatio = (t: TimeSample): number => (t.realMs > 0 ? cpuTotalMs(t) / t.realMs : 0);
export type LaunchFn = typeof launch;

export async function runTimed(
	cmd: readonly string[],
	launchFn: LaunchFn = launch,
	options?: LaunchOptions,
): Promise<{ run: Launch; timed: TimeSample }> {
	const run = await launchFn(["/usr/bin/time", "-l", ...cmd], options);
	return { run, timed: parseTimeL(run.stderr) };
}

export function loadRefusal(load: number, ceiling = maxLoad()): string | undefined {
	if (!contaminated(load, ceiling)) return undefined;
	const measured = Math.round(load * 100) / 100;
	return `startup-cpu: REFUSED load ${measured} exceeds ${ceiling}, contaminated`;
}

export function summarizePairs(pairs: readonly CpuPair[]) {
	if (pairs.length === 0) throw new RangeError("summarizePairs needs at least one pair");
	const med = (values: readonly number[]): number => percentile(values, 0.5);
	const cpu = (t: TimeSample): number => cpuTotalMs(t);
	return {
		bareCpuMs: med(pairs.map((pair) => cpu(pair.bare))),
		appCpuMs: med(pairs.map((pair) => cpu(pair.app))),
		cpuDiffMs: med(pairs.map((pair) => cpu(pair.app) - cpu(pair.bare))),
		realDiffMs: med(pairs.map((pair) => pair.app.realMs - pair.bare.realMs)),
	};
}

// CPU at least half the real difference: crust did the extra time itself. Under half: it waited.
export function verdictLine(summary: { cpuDiffMs: number; realDiffMs: number }): string {
	if (summary.realDiffMs <= 0)
		return `verdict: inconclusive, median real difference ${summary.realDiffMs} ms is not positive at the 0.01 s resolution of /usr/bin/time -l (median CPU difference ${summary.cpuDiffMs} ms)`;
	if (summary.cpuDiffMs >= summary.realDiffMs / 2)
		return `verdict: CPU, median paired CPU difference ${summary.cpuDiffMs} ms against median real difference ${summary.realDiffMs} ms: the extra time is mostly work the app arm process did itself`;
	return `verdict: wait, median paired CPU difference ${summary.cpuDiffMs} ms against median real difference ${summary.realDiffMs} ms: most of the extra time elapsed without the app arm process consuming CPU`;
}

export interface CpuDeps {
	load?: () => number;
	preflight?: () => Promise<void>;
	measureOnce?: typeof measureArm;
}

async function defaultPreflight(): Promise<void> {
	const prebuilt = await ensurePrebuiltShim(resolve(import.meta.dir, "../.."));
	if (prebuilt.built) console.error(`startup-cpu: built ${prebuilt.path} before measuring`);
	await buildAppArm(prebuilt.path);
}

const fail = (message: string): number => {
	console.error(`startup-cpu: FAIL ${message}`);
	return 1;
};

export async function measure(runs: number, deps: CpuDeps = {}): Promise<number> {
	if (process.platform !== "darwin") return fail("needs macOS/WebKit");
	if (!Number.isInteger(runs) || runs < MIN_RUNS)
		return fail(`--runs must be an integer >= ${MIN_RUNS}`);
	try {
		await (deps.preflight ?? defaultPreflight)();
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-cpu: REFUSED preflight failed, ${why}`);
		return REFUSED_EXIT;
	}
	const ceiling = maxLoad();
	const getLoad = deps.load ?? ((): number => loadavg()[0] ?? 0);
	const startLoad = getLoad();
	const refusal = loadRefusal(startLoad, ceiling);
	if (refusal !== undefined) {
		console.error(refusal);
		return REFUSED_EXIT;
	}
	console.log(`load start: ${Math.round(startLoad * 100) / 100} (ceiling ${ceiling})`);
	const measureOnce = deps.measureOnce ?? measureArm;
	const stamp = Date.now().toString(36);
	const pairs: CpuPair[] = [];
	const shims: ShimRoutes = {};
	const timedStack: TimeSample[] = [];
	const timedLaunch: LaunchFn = async (cmd, options) => {
		const { run, timed } = await runTimed(cmd, launch, options);
		timedStack.push(timed);
		return run;
	};
	for (let round = 0; round < runs + PRIME_ROUNDS; round++) {
		const prime = round < PRIME_ROUNDS;
		const keptRound = round - PRIME_ROUNDS;
		const order = ROTATION[keptRound < 0 ? 0 : keptRound % ROTATION.length] ?? [];
		const byArm = new Map<BudgetArm, TimeSample>();
		for (const [index, item] of roundLaunches(order, prime).entries()) {
			const sample = await measureOnce(item.arm, `${round}-${index}`, stamp, BARE_ARM, {
				launchFn: timedLaunch,
			});
			const timed = timedStack.pop();
			if (!item.kept) continue;
			if (timed === undefined)
				throw new Error(`${item.arm} run ${round}: no time -l summary`);
			byArm.set(item.arm, timed);
			console.log(
				`round ${keptRound} ${item.arm} real ${timed.realMs} ms user ${timed.userMs} ms sys ${timed.sysMs} ms cpu ${cpuTotalMs(timed)} ms ratio ${cpuRatio(timed).toFixed(2)}`,
			);
			if (item.arm === "app") shims.app = shimRoute(sample);
		}
		if (prime) continue;
		const bare = byArm.get("bare");
		const app = byArm.get("app");
		if (bare === undefined || app === undefined)
			throw new Error(`round ${keptRound} missing an arm`);
		pairs.push({ round: keptRound, bare, app });
	}
	console.log(`load end: ${Math.round(getLoad() * 100) / 100} (reported, never judged)`);
	const unshipped = unshippedArms(shims);
	if (unshipped.length > 0) {
		console.error(
			`startup-cpu: REFUSED app shim ${shims.app?.kind ?? "unreported"}, not a shipped launch`,
		);
		return REFUSED_EXIT;
	}
	const summary = summarizePairs(pairs);
	console.log(
		`median cpu bare ${summary.bareCpuMs} ms app ${summary.appCpuMs} ms paired difference ${summary.cpuDiffMs} ms over ${pairs.length} pairs`,
	);
	console.log(`median real paired difference ${summary.realDiffMs} ms`);
	console.log(verdictLine(summary));
	return 0;
}

if (import.meta.main) {
	const cli = cac("startup-cpu-attribution");
	cli.option("--runs <n>", `kept rounds per arm (min ${MIN_RUNS})`, {
		default: String(MIN_RUNS),
	});
	cli.help();
	const parsed = cli.parse();
	try {
		process.exitCode = await measure(Number(parsed.options.runs));
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-cpu: FAIL ${why}`);
		process.exitCode = 1;
	}
}
