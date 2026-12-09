/**
 * Startup budget: crust's launch overhead over the bare AppKit floor. A bare AppKit window
 * plus stock WKWebView already costs 536-568 ms to first frame here (`10-startup-bare.md`), so
 * total startup can never be 10 ms: crust owns its overhead over that floor (`BUDGET_MS`).
 * Three arms run as child processes of the existing drivers (one arm per process; the bare
 * driver runs its CLI at module evaluation):
 *   bare     stock AppKit + inline page (`startup-bare.ts`), default `bare-launch` (finished
 *            launch under a main menu); legacy `bare-inline` still selectable.
 *   platform old crust scaffold: platform, bridge, window, page (`startup.ts`).
 *   app      fixture built by `crust build`, binary started directly: the artefact a user
 *            starts, never the dev TypeScript entry. Build runs once before sampling, so its
 *            cost is never inside a sample; a failed build refuses the run.
 *   bun scripts/perf/startup-budget.ts --runs 5 [--floor bare-launch|bare-inline] [--keep <dir>]
 * A checkout has no dist/native, so the shim would TinyCC-compile at launch (~21.5 ms charged
 * to crust). The script builds the prebuilt shim once before any arm when absent: outside every
 * sample, and the load check reads after it. JSON `shim` records each crust arm's route; a run
 * that still compiled is refused rather than reported.
 * The first round is prime (`PRIME_ROUNDS`): all 6 launches discarded, so session-start costs
 * (fresh binary first exec, WebKit service spawn) miss the kept set. Cost about 2 s at 11 runs.
 * Every arm records its conditions snapshot and both origins (process start; first line after
 * snapshot). The `appAfterSnapshot*` keys repeat the app arm's p50/overhead on the second origin,
 * where harness rows both arms pay drop out of the difference.
 * Prints one JSON line with each arm's p50 and overhead over bare, exits 1 when app overhead p50
 * exceeds the first ceiling (`APP_OVERHEAD_P50_CEILING_MS` in startup-budget-gate.ts, a ratchet
 * from the current reading, not the 10 ms objective). The p95 prints and is reported, never gated:
 * its spread on a loaded runner is the load, and the contamination refusal below covers a run that
 * load makes meaningless. Arms that cannot paint (zero frames, no first paint) skip, exit 3
 * (`SKIPPED_EXIT`), one named line: painting needs a compositor and a drawable window, so that says
 * the runner cannot measure, not that crust regressed. CI maps exit 3 to a pass with the skip in
 * the job summary; every other exit keeps its meaning. `--keep <dir>` also copies every sample
 * (warm-ups labelled) plus one summary JSON to that directory (`startup-budget-keep.ts`).
 * A run is refused, exit 2 and no budget verdict, when 1-minute load is over the ceiling before
 * the first arm, or a crust arm compiled the shim: at that load numbers cannot be trusted, and a
 * caller must tell "over budget" from "could not measure". The end load is recorded, never judged:
 * the run's own launches raise it.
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
	PRIME_ROUNDS,
	roundLaunches,
	shimRoute,
} from "./startup-budget-arms.ts";
import { writeKeepSummary } from "./startup-budget-keep.ts";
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

/** Rotate arms so each is first/middle/last over three rounds; a fixed position meets a different machine. */
const ROTATION: readonly (readonly BudgetArm[])[] = [
	["app", "bare", "platform"],
	["bare", "platform", "app"],
	["platform", "app", "bare"],
];

/** The prebuilt shim a shipped darwin launch dlopens from this checkout. */
export { prebuiltShimPath } from "./startup-budget-shim.ts";

export async function measure(runs: number, floor: string = BARE_ARM, keep = ""): Promise<number> {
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
		for (let round = 0; round < runs + PRIME_ROUNDS; round++) {
			const prime = round < PRIME_ROUNDS;
			// Rotation indexes kept rounds: a prime round must not shift the kept phase
			// (shifted-phase prime sessions read bare slot-1 kept launches ~15 ms fast).
			const keptRound = round - PRIME_ROUNDS;
			const order = ROTATION[keptRound < 0 ? 0 : keptRound % ROTATION.length] ?? [];
			for (const [index, launch] of roundLaunches(order, prime).entries()) {
				const sample = await measureArm(launch.arm, `${round}-${index}`, stamp, floor, {
					keepDir: keep || undefined,
					warmup: !launch.kept,
				});
				// First launch of each kind is the discarded warm-up; a prime round keeps nothing.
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
	if (keep) writeKeepSummary(keep, stamp, { floor, ...result });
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
	cli.option(
		"--keep <dir>",
		"also keep every sample (warm-ups labelled) plus one summary JSON in <dir>",
	);
	cli.help();
	const parsed = cli.parse();
	try {
		process.exitCode = await measure(
			Number(parsed.options.runs),
			String(parsed.options.floor ?? BARE_ARM),
			String(parsed.options.keep ?? ""),
		);
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-budget: FAIL ${why}`);
		process.exitCode = 1;
	}
}
