/**
 * Startup CPU attribution: the budget's bare and app arms, with CPU time read in-process at
 * every mark (see `src/cli/perf/cpu-rusage.ts`: the bare driver and the app fixture record rusage
 * ticks beside their marks). Wall clock alone cannot say whether the app arm's extra ~18 ms is
 * CPU crust consumed or time spent waiting; this pairs the arms per round and reads each
 * segment's wall delta against its CPU delta, then the median CPU difference at first frame
 * against the median wall difference. Staging, priming and rotation match `startup-budget.ts`;
 * arm definitions are imported, never copied, and launches go through the budget's own launcher
 * (its 30 s spawn timeout included). Samples are kept in a scratch directory via the budget's
 * keep path, only so the marks can be read; the directory is removed when the run ends.
 *   probe-run -c 'bun scripts/perf/startup-cpu-attribution.ts --runs 5'   (from the repo root)
 * Limits: rusage covers the arm process only, WebKit XPC services from launchd are in neither
 * total, and page anchors in the app record carry no CPU (they stamp in the webview process),
 * so segments ending at an anchor print wall only. Exits mirror the budget: 2 refused (start
 * load over the ceiling, preflight failure, or a crust arm that did not prove a prebuilt shim),
 * 3 skipped when an arm cannot paint, 1 for a bad invocation or a broken run.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
import { keepSamplePath } from "./startup-budget-keep.ts";
import { SKIPPED_EXIT, skipLine } from "./startup-budget-gate.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";
import {
	type ArmCpu,
	type CpuPair,
	type CpuSampleRecord,
	cpuTotalMs,
	segmentRows,
	summarizePairs,
	verdictLine,
} from "./startup-cpu-summary.ts";
import { bootSplitLines } from "./startup-boot-split.ts";
import {
	contaminated,
	maxLoad,
	MIN_RUNS,
	REFUSED_EXIT,
	type ShimRoutes,
	unshippedArms,
} from "./startup-budget-summary.ts";

export interface CpuDeps {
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

/** The mark whose rusage stands for first frame: the floor's own paint mark, the app's report. */
function paintCpu(record: CpuSampleRecord, arm: BudgetArm) {
	const mark = arm === "bare" ? record.cpuMarks?.firstRaf : record.cpuMarks?.reportAt;
	if (mark === undefined) throw new Error(`${arm} record has no rusage mark at first frame`);
	return { userMs: mark.userMs, sysMs: mark.sysMs };
}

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
	const startLoad = loadavg()[0] ?? 0;
	if (contaminated(startLoad, ceiling)) {
		const loadText = Math.round(startLoad * 100) / 100;
		console.error(`startup-cpu: REFUSED load ${loadText} exceeds ${ceiling}, contaminated`);
		return REFUSED_EXIT;
	}
	console.log(`load start: ${Math.round(startLoad * 100) / 100} (ceiling ${ceiling})`);
	const measureOnce = deps.measureOnce ?? measureArm;
	const stamp = Date.now().toString(36);
	const keepDir = mkdtempSync(join(tmpdir(), "crust-cpu-"));
	const pairs: CpuPair[] = [];
	const shims: ShimRoutes = {};
	try {
		for (let round = 0; round < runs + PRIME_ROUNDS; round++) {
			const prime = round < PRIME_ROUNDS;
			const keptRound = round - PRIME_ROUNDS;
			const order =
				Math.max(0, keptRound) % 2 === 0
					? (["app", "bare"] as const)
					: (["bare", "app"] as const);
			const byArm = new Map<BudgetArm, ArmCpu>();
			for (const [index, item] of roundLaunches(order, prime).entries()) {
				const label = `startup-budget-${item.arm}-${stamp}-${round}-${index}`;
				const sample = await measureOnce(item.arm, `${round}-${index}`, stamp, BARE_ARM, {
					keepDir,
					warmup: !item.kept,
				});
				if (!item.kept) continue;
				const record = JSON.parse(
					readFileSync(keepSamplePath(keepDir, label), "utf8"),
				) as CpuSampleRecord;
				const paint = paintCpu(record, item.arm);
				byArm.set(item.arm, { sampleMs: sample.totalMs, paint });
				console.log(
					`round ${keptRound} ${item.arm} wall ${sample.totalMs} ms user ${paint.userMs.toFixed(3)} ms sys ${paint.sysMs.toFixed(3)} ms cpu ${cpuTotalMs(paint).toFixed(3)} ms ratio ${(cpuTotalMs(paint) / sample.totalMs).toFixed(3)}`,
				);
				for (const row of segmentRows(record)) {
					console.log(
						`  seg ${row.name} wall ${row.wallMs} ms cpu ${row.cpuMs === undefined ? "-" : `${row.cpuMs.toFixed(3)} ms`} ratio ${row.ratio === undefined ? "-" : row.ratio.toFixed(3)}`,
					);
				}
				if (item.arm === "app") {
					for (const line of bootSplitLines(record)) console.log(line);
				}
				if (item.arm === "app") shims.app = shimRoute(sample);
			}
			if (prime) continue;
			const bare = byArm.get("bare");
			const app = byArm.get("app");
			if (bare === undefined || app === undefined)
				throw new Error(`round ${keptRound} missing an arm`);
			pairs.push({ round: keptRound, bare, app });
		}
	} catch (error) {
		const skipped = skipLine(error);
		if (skipped === undefined) throw error;
		console.error(skipped);
		return SKIPPED_EXIT;
	} finally {
		rmSync(keepDir, { recursive: true, force: true });
	}
	console.log(
		`load end: ${Math.round((loadavg()[0] ?? 0) * 100) / 100} (reported, never judged)`,
	);
	// Only the arms this instrument launches are judged. `unshippedArms` iterates both
	// arms regardless of the routes passed, so the platform arm, which never runs
	// here, is dropped by name rather than by narrowing the object.
	const unshipped = unshippedArms(shims).filter((arm) => arm !== "platform");
	if (unshipped.length > 0) {
		const arm = unshipped[0] ?? "app";
		console.error(
			`startup-cpu: REFUSED ${arm} shim ${shims[arm]?.kind ?? "unreported"}, not a shipped launch`,
		);
		return REFUSED_EXIT;
	}
	const summary = summarizePairs(pairs);
	console.log(
		`median cpu bare ${summary.bareCpuMs.toFixed(3)} ms app ${summary.appCpuMs.toFixed(3)} ms paired difference ${summary.cpuDiffMs.toFixed(3)} ms over ${pairs.length} pairs`,
	);
	console.log(`median wall paired difference ${summary.realDiffMs} ms`);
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
