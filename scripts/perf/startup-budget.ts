/**
 * Startup budget: crust's launch overhead over the bare AppKit floor.
 *
 * A bare AppKit window plus a stock WKWebView already costs 536 to 568 ms to
 * first frame on this machine (docs/reviews/perf/10-startup-bare.md), so total
 * process startup can never be 10 ms. What crust owns is its overhead over that
 * floor, and that is what BUDGET_MS holds.
 *
 * Both arms run as child processes of the existing drivers, because each is one
 * arm per process and startup-bare.ts runs its CLI at module evaluation:
 *   bun scripts/perf/startup-budget.ts --runs 5
 * Prints one JSON line {bareP50,crustP50,overheadP50,overheadP95,runs,load} and
 * exits 1 when the overhead p95 exceeds the budget.
 */
import { readFileSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { ARMS } from "./startup-bare-arms.ts";

/** The part of startup crust owns: everything above the AppKit/WebKit floor. */
export const BUDGET_MS = 10;
/** Below this, a p95 is one sample wearing a percentile's name. */
export const MIN_RUNS = 5;
const BARE_ARM = "bare-inline";
const CHILD_TIMEOUT_MS = 30_000;
const root = resolve(import.meta.dir, "../..");
const samples = join(root, "docs/reviews/perf/startup");

/** The one JSON shape the script prints, and the whole verdict surface. */
export interface Budget {
	bareP50: number;
	crustP50: number;
	overheadP50: number;
	overheadP95: number;
	runs: number;
	load: number;
}

/** Nearest-rank percentile, the same rule the existing startup summaries use. */
export function percentile(values: readonly number[], q: number): number {
	if (values.length === 0) throw new RangeError("percentile needs at least one sample");
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
}

/**
 * Pair each crust run with the bare run of its round: the overhead is a
 * per-pair difference, so machine drift shared by both arms cancels out.
 */
export function summarize(
	bare: readonly number[],
	crust: readonly number[],
	load: number,
): Budget {
	if (bare.length !== crust.length) {
		throw new RangeError(
			`paired runs need equal samples: bare ${bare.length}, crust ${crust.length}`,
		);
	}
	if (bare.length < MIN_RUNS) {
		throw new RangeError(
			`at least ${MIN_RUNS} runs are needed to mean anything: got ${bare.length}`,
		);
	}
	const overhead = crust.map((value, index) => value - (bare[index] ?? 0));
	return {
		bareP50: percentile(bare, 0.5),
		crustP50: percentile(crust, 0.5),
		overheadP50: percentile(overhead, 0.5),
		overheadP95: percentile(overhead, 0.95),
		runs: bare.length,
		load: Math.round(load * 100) / 100,
	};
}

/** The verdict is on the tail: a median under budget still ships half over it. */
export function failsBudget(result: Budget, threshold = BUDGET_MS): boolean {
	return result.overheadP95 > threshold;
}

type Arm = "bare" | "crust";

interface Launch {
	code: number;
	stdout: string;
	stderr: string;
}

interface Sample {
	totalMs: number;
	painted?: boolean;
}

const tail = (text: string): string => {
	const lines = text
		.trim()
		.split("\n")
		.filter((line) => line.trim().length > 0);
	return (lines.at(-1) ?? "").trim().slice(0, 200);
};

async function launch(cmd: string[]): Promise<Launch> {
	const child = Bun.spawn({ cmd, cwd: root, stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => child.kill("SIGTERM"), CHILD_TIMEOUT_MS);
	try {
		const [stdout, stderr, code] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		return { code, stdout, stderr };
	} finally {
		clearTimeout(timer);
	}
}

/** One arm, one process: the drivers are process-single-shot by design. */
async function measureArm(arm: Arm, round: number, stamp: string): Promise<number> {
	const label = `startup-budget-${arm}-${stamp}-${round}`;
	const path = join(samples, `${label}.json`);
	const driver = arm === "bare" ? "startup-bare.ts" : "startup.ts";
	const cmd = [process.execPath, join("scripts/perf", driver), "measure", "--label", label];
	if (arm === "bare") cmd.push("--arm", BARE_ARM);
	const run = await launch(cmd);
	try {
		if (run.code !== 0) {
			const why = tail(run.stderr || run.stdout);
			throw new Error(`${arm} run ${round} exited ${run.code}: ${why}`);
		}
		const sample = JSON.parse(readFileSync(path, "utf8")) as Sample;
		if (sample.painted === false) throw new Error(`${arm} run ${round} never reached first paint`);
		if (!Number.isFinite(sample.totalMs) || sample.totalMs <= 0) {
			throw new Error(`${arm} run ${round} reported ${sample.totalMs} ms`);
		}
		return sample.totalMs;
	} finally {
		// The drivers always write their sample into the repo; a budget run leaves none.
		rmSync(path, { force: true });
	}
}

export async function measure(runs: number): Promise<number> {
	if (process.platform !== "darwin") {
		console.error("startup-budget: FAIL needs macOS/WebKit");
		return 1;
	}
	if (!Number.isInteger(runs) || runs < MIN_RUNS) {
		console.error(`startup-budget: FAIL --runs must be an integer >= ${MIN_RUNS}`);
		return 1;
	}
	if (ARMS[BARE_ARM] === undefined) {
		console.error(`startup-budget: FAIL unknown bare arm ${BARE_ARM}`);
		return 1;
	}
	const stamp = Date.now().toString(36);
	const bare: number[] = [];
	const crust: number[] = [];
	const startLoad = loadavg()[0] ?? 0;
	for (let round = 0; round < runs; round++) {
		// Alternate the order so drifting machine load cannot favour one arm.
		const order: Arm[] = round % 2 === 0 ? ["bare", "crust"] : ["crust", "bare"];
		for (const arm of order) {
			const ms = await measureArm(arm, round, stamp);
			(arm === "bare" ? bare : crust).push(ms);
		}
	}
	const result = summarize(bare, crust, Math.max(startLoad, loadavg()[0] ?? 0));
	console.log(JSON.stringify(result));
	if (failsBudget(result)) {
		console.error(
			`startup-budget: FAIL overhead p95 ${result.overheadP95} ms exceeds the ${BUDGET_MS} ms budget`,
		);
		return 1;
	}
	return 0;
}

if (import.meta.main) {
	const cli = cac("startup-budget");
	cli.option("--runs <n>", `runs per arm (min ${MIN_RUNS})`, { default: String(MIN_RUNS) });
	cli.help();
	const parsed = cli.parse();
	try {
		process.exitCode = await measure(Number(parsed.options.runs));
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-budget: FAIL ${why}`);
		process.exitCode = 1;
	}
}
