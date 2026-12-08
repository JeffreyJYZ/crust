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
 * Prints one JSON line with each arm's p50 and its overhead over bare, and exits 1
 * when any arm's overhead p95 exceeds the budget, naming that arm.
 *
 * A run is refused, with exit 2 and no budget verdict, when the 1-minute load average
 * is over MAX_LOAD before the first arm runs, or when a crust arm compiled the shim:
 * at that load the numbers cannot be trusted, and a caller must be able to tell
 * "over budget" from "could not measure". The end reading is recorded in the JSON but
 * never refuses a run, because the run's own launches raise it.
 */
import { existsSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { shimName } from "../../src/platform/darwin/shim-loader.ts";
import { ARMS as BARE_ARMS } from "./startup-bare-arms.ts";
import {
	APP_BINARY,
	BARE_ARM,
	type BudgetArm,
	buildAppArm,
	LEGACY_BARE_ARM,
	measureArm,
	tail,
} from "./startup-budget-arms.ts";
import {
	BUDGET_MS,
	contaminated,
	contaminationLine,
	exceededArms,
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
 * Rotate the arms so each one is first, middle and last over three rounds: with
 * drifting machine load an arm fixed to one position is measured against a
 * different machine every round.
 */
const ROTATION: readonly (readonly BudgetArm[])[] = [
	["app", "bare", "platform"],
	["bare", "platform", "app"],
	["platform", "app", "bare"],
];

/** The prebuilt shim a shipped darwin launch dlopens from this checkout. */
export function prebuiltShimPath(
	root: string,
	platform = process.platform,
	arch = process.arch,
): string {
	return join(root, "dist", "native", shimName(platform, arch));
}

/**
 * Make the arms measure a shipped launch: build the shim once when dist/native is
 * absent, before any arm runs. Building rather than refusing because a checkout is
 * the one place that can compile, and a manual step before every run is what gets
 * forgotten, silently charging TinyCC's ~21.5 ms to crust again.
 */
async function ensurePrebuiltShim(root: string): Promise<{ path: string; built: boolean }> {
	const path = prebuiltShimPath(root);
	if (existsSync(path)) return { path, built: false };
	const child = Bun.spawn({
		cmd: [process.execPath, "run", "build:native"],
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	if (code !== 0)
		throw new Error(`bun run build:native exited ${code}: ${tail(stderr || stdout)}`);
	if (!existsSync(path)) {
		throw new Error(
			`dist/native has no ${shimName(process.platform, process.arch)} after the build: ` +
				"the run would measure TinyCC, not a shipped launch",
		);
	}
	return { path, built: true };
}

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
	for (let round = 0; round < runs; round++) {
		for (const arm of ROTATION[round % ROTATION.length] ?? []) {
			const sample = await measureArm(arm, round, stamp, floor);
			samples[arm].push({
				totalMs: sample.totalMs,
				afterSnapshotMs: sample.afterSnapshotMs,
			});
			if (arm !== "bare") shims[arm] = sample.shim ?? { kind: "unreported" };
		}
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
