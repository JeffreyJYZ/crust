/**
 * Startup budget: crust's launch overhead over the bare AppKit floor.
 *
 * A bare AppKit window plus a stock WKWebView already costs 536 to 568 ms to
 * first frame on this machine (docs/reviews/perf/10-startup-bare.md), so total
 * process startup can never be 10 ms. What crust owns is its overhead over that
 * floor, and that is what BUDGET_MS holds.
 *
 * Three arms run as child processes of the existing drivers, because each is one
 * arm per process and startup-bare.ts runs its CLI at module evaluation:
 *   bare     stock AppKit and an inline page (startup-bare.ts)
 *   platform the old crust scaffold: platform, bridge, window, page (startup.ts)
 *   app      the fixture built by the repo's own `crust build` and its binary started
 *            directly, so the arm measures the artefact a user starts, never the
 *            dev-mode TypeScript entry. The build runs once before sampling, so its
 *            cost is never inside a sample, and a failed build refuses the run.
 *
 *   bun scripts/perf/startup-budget.ts --runs 5
 *
 * Prints one JSON line with each arm's p50 and its overhead over bare, and exits 1
 * when any arm's overhead p95 exceeds the budget, naming that arm.
 *
 * A run is refused, with exit 2 and no JSON, when the 1-minute load average is over
 * MAX_LOAD before the first arm runs: at that load the numbers cannot be trusted, and
 * a caller must be able to tell "over budget" from "could not measure". The end
 * reading is recorded in the JSON but never refuses a run, because the run's own
 * launches raise it.
 */
import { loadavg } from "node:os";
import { cac } from "cac";
import { ARMS as BARE_ARMS } from "./startup-bare-arms.ts";
import {
	APP_BINARY,
	BARE_ARM,
	type BudgetArm,
	buildAppArm,
	measureArm,
} from "./startup-budget-arms.ts";
import {
	BUDGET_MS,
	CONTAMINATED_EXIT,
	contaminated,
	contaminationLine,
	exceededArms,
	MAX_LOAD,
	maxLoad,
	MIN_RUNS,
	reportedLoad,
	summarize,
} from "./startup-budget-summary.ts";

export * from "./startup-budget-summary.ts";

/**
 * Rotate the arms so each one is first, middle and last over three rounds: with
 * drifting machine load an arm fixed to one position is measured against a
 * different machine every round.
 */
const ROTATION: readonly (readonly BudgetArm[])[] = [
	["app", "bare", "platform"],
	["bare", "platform", "app"],
	["platform", "app", "bare"],
];

export async function measure(runs: number): Promise<number> {
	if (process.platform !== "darwin") {
		console.error("startup-budget: FAIL needs macOS/WebKit");
		return 1;
	}
	if (!Number.isInteger(runs) || runs < MIN_RUNS) {
		console.error(`startup-budget: FAIL --runs must be an integer >= ${MIN_RUNS}`);
		return 1;
	}
	if (BARE_ARMS[BARE_ARM] === undefined) {
		console.error(`startup-budget: FAIL unknown bare arm ${BARE_ARM}`);
		return 1;
	}
	// Preflight: build the artefact the app arm starts before any sample exists, so
	// the build's seconds are never inside a measurement. A build that cannot run
	// refuses the run by name instead of measuring the dev entry in its place.
	try {
		await buildAppArm();
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-budget: REFUSED app build failed, ${why}`);
		return 1;
	}
	const stamp = Date.now().toString(36);
	const samples: Record<BudgetArm, number[]> = { bare: [], platform: [], app: [] };
	const ceiling = maxLoad();
	const startLoad = loadavg()[0] ?? 0;
	if (contaminated(startLoad, ceiling)) {
		console.error(contaminationLine(startLoad, ceiling));
		return CONTAMINATED_EXIT;
	}
	for (let round = 0; round < runs; round++) {
		for (const arm of ROTATION[round % ROTATION.length] ?? []) {
			samples[arm].push(await measureArm(arm, round, stamp));
		}
	}
	const endLoad = loadavg()[0] ?? 0;
	const result = summarize(samples, reportedLoad(startLoad, endLoad), APP_BINARY);
	console.log(JSON.stringify(result));
	const over = exceededArms(result);
	if (over.length > 0) {
		const named = over.map(({ arm, p95 }) => `${arm} overhead p95 ${p95} ms`).join(" and ");
		const verb = over.length === 1 ? "exceeds" : "exceed";
		console.error(`startup-budget: FAIL ${named} ${verb} the ${BUDGET_MS} ms budget`);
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
