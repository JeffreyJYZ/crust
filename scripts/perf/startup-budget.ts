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
 *   bare     stock AppKit and an inline page (startup-bare.ts), by default the
 *            arm that finishes the launch under a main menu (bare-launch); the
 *            old launch-skipping floor is still selectable (bare-inline)
 *   platform the old crust scaffold: platform, bridge, window, page (startup.ts)
 *   app      the fixture built by the repo's own `crust build` and its binary started
 *            directly, so the arm measures the artefact a user starts, never the
 *            dev-mode TypeScript entry. The build runs once before sampling, so its
 *            cost is never inside a sample, and a failed build refuses the run.
 *
 *   bun scripts/perf/startup-budget.ts --runs 5 [--floor bare-launch|bare-inline]
 *
 * A checkout has no dist/native, so the shim would be TinyCC-compiled at launch and
 * its ~21.5 ms charged to crust. The script builds the prebuilt shim once, before any
 * arm runs, when dist/native is absent: the build is outside every sample, and the
 * load check reads the machine after it. The JSON's `shim` key records the route each
 * crust arm took, and a run that still compiled is refused rather than reported.
 *
 * Every arm records its conditions snapshot and both origins: first frame from process
 * start, and first frame from the first line after that snapshot. The `appAfterSnapshot*`
 * keys are the app arm's p50 and overhead on the second origin, where the harness rows
 * both arms pay are removed from the difference.
 *
 * Prints one JSON line with each arm's p50 and overhead over bare, and exits 1 when app
 * overhead p50 exceeds the first ceiling (`APP_OVERHEAD_P50_CEILING_MS` in startup-budget-gate.ts,
 * a ratchet from the current reading, not the 10 ms objective). The p95 is printed and reported,
 * never gated: its spread on a loaded runner is the load, and the contamination refusal below
 * covers a run that load makes meaningless. A run whose arms cannot paint (zero frames, no first
 * paint) skips instead, exit 3 (`SKIPPED_EXIT`), one named line: painting needs a compositor and
 * a drawable window, so that says the runner cannot measure, not that crust regressed. CI maps
 * exit 3 to a pass with the skip in the job summary; every other exit keeps its meaning.
 *
 * A run is refused, with exit 2 and no budget verdict, when the 1-minute load average
 * is over MAX_LOAD before the first arm runs, or when a crust arm compiled the shim:
 * at that load the numbers cannot be trusted, and a caller must be able to tell
 * "over budget" from "could not measure". The end reading is recorded in the JSON but
 * never refuses a run, because the run's own launches raise it.
 */
import { loadavg } from "node:os";
import { resolve } from "node:path";
import { cac } from "cac";
import { ARMS as BARE_ARMS } from "./startup-bare-arms.ts";
import {
	APP_BINARY,
	BARE_ARM,
	type BudgetArm,
	buildAppArm,
	LEGACY_BARE_ARM,
	measureArm,
	roundLaunches,
	shimRoute,
} from "./startup-budget-arms.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";
import {
	APP_OVERHEAD_P50_CEILING_MS,
	exceedsAppCeiling,
	SKIPPED_EXIT,
	skipLine,
} from "./startup-budget-gate.ts";
import {
	contaminated,
	contaminationLine,
	MAX_LOAD,
	maxLoad,
	MIN_RUNS,
	REFUSED_EXIT,
	reportedLoad,
	type ArmRun,
	type ShimRoutes,
	summarize,
	unshippedArms,
} from "./startup-budget-summary.ts";

export * from "./startup-budget-summary.ts";

/**
 * Rotate arms so each is first, middle and last over three rounds: with drifting load an
 * arm fixed to one position is measured against a different machine every round.
 */
const ROTATION: readonly (readonly BudgetArm[])[] = [
	["app", "bare", "platform"],
	["bare", "platform", "app"],
	["platform", "app", "bare"],
];

/** The prebuilt shim a shipped darwin launch dlopens from this checkout. */
export { prebuiltShimPath } from "./startup-budget-shim.ts";

export async function measure(runs: number, floor: string = BARE_ARM): Promise<number> {
	if (process.platform !== "darwin") {
		console.error("startup-budget: FAIL needs macOS/WebKit");
		return 1;
	}
	if (!Number.isInteger(runs) || runs < MIN_RUNS) {
		console.error(`startup-budget: FAIL --runs must be an integer >= ${MIN_RUNS}`);
		return 1;
	}
	if (BARE_ARMS[floor] === undefined) {
		console.error(`startup-budget: FAIL unknown bare arm ${floor}`);
		return 1;
	}
	let prebuilt: { path: string; built: boolean };
	try {
		prebuilt = await ensurePrebuiltShim(resolve(import.meta.dir, "../.."));
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-budget: FAIL shim preflight: ${why}`);
		return REFUSED_EXIT;
	}
	if (prebuilt.built) console.error(`startup-budget: built ${prebuilt.path} before measuring`);
	// The app arm is the compiled binary, so its build is preflight too. A build that
	// cannot run refuses the run by name instead of measuring the dev entry in its place.
	try {
		await buildAppArm(prebuilt.path);
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-budget: REFUSED app build failed, ${why}`);
		return REFUSED_EXIT;
	}
	const stamp = Date.now().toString(36);
	const samples: Record<BudgetArm, ArmRun[]> = { bare: [], platform: [], app: [] };
	const shims: ShimRoutes = {};
	const ceiling = maxLoad();
	const startLoad = loadavg()[0] ?? 0;
	if (contaminated(startLoad, ceiling)) {
		console.error(contaminationLine(startLoad, ceiling));
		return REFUSED_EXIT;
	}
	try {
		for (let round = 0; round < runs; round++) {
			const order = ROTATION[round % ROTATION.length] ?? [];
			for (const [index, launch] of roundLaunches(order).entries()) {
				const sample = await measureArm(launch.arm, `${round}-${index}`, stamp, floor);
				// The first launch of each kind is the discarded warm-up; only the
				// steady-state one is a sample.
				if (!launch.kept) continue;
				samples[launch.arm].push({
					totalMs: sample.totalMs,
					afterSnapshotMs: sample.afterSnapshotMs,
				});
				if (launch.arm !== "bare") shims[launch.arm] = shimRoute(sample);
			}
		}
	} catch (error) {
		// Cannot paint is the environment, not a regression: skip by name; anything else propagates.
		const skipped = skipLine(error);
		if (skipped === undefined) throw error;
		console.error(skipped);
		return SKIPPED_EXIT;
	}
	const endLoad = loadavg()[0] ?? 0;
	const result = summarize(samples, reportedLoad(startLoad, endLoad), APP_BINARY, shims);
	console.log(JSON.stringify({ floor, ...result }));
	const unshipped = unshippedArms(result.shim);
	if (unshipped.length > 0) {
		const named = unshipped
			.map((arm) => `${arm} shim ${result.shim[arm]?.kind ?? "unreported"}`)
			.join(" and ");
		console.error(
			`startup-budget: FAIL ${named}: the run measured TinyCC or an unknown shim, not a shipped launch`,
		);
		return REFUSED_EXIT;
	}
	if (exceedsAppCeiling(result)) {
		console.error(
			`startup-budget: FAIL app overhead p50 ${result.appOverheadP50} ms exceeds the ${APP_OVERHEAD_P50_CEILING_MS} ms ceiling`,
		);
		return 1;
	}
	return 0;
}

if (import.meta.main) {
	const cli = cac("startup-budget");
	cli.option("--runs <n>", `runs per arm (min ${MIN_RUNS})`, { default: String(MIN_RUNS) });
	cli.option("--floor <arm>", `bare floor arm (default ${BARE_ARM}, legacy ${LEGACY_BARE_ARM})`, {
		default: BARE_ARM,
	});
	cli.help();
	const parsed = cli.parse();
	try {
		process.exitCode = await measure(
			Number(parsed.options.runs),
			String(parsed.options.floor ?? BARE_ARM),
		);
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-budget: FAIL ${why}`);
		process.exitCode = 1;
	}
}
