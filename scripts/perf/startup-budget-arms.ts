/** One arm of the startup budget per process: each driver is single-shot and writes one sample. */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { shimName } from "../../src/platform/darwin/shim-loader.ts";
import { fixtureApp } from "./fixtures/startup-app/fixture.ts";
import { paintSkipReason } from "./startup-budget-gate.ts";
import { keepSampleCopy } from "./startup-budget-keep.ts";
import { appArmEnv, launch, tail } from "./startup-budget-launch.ts";
import { INTERMEDIATE_ARM_SPECS } from "./startup-budget-arms-intermediate.ts";
import type { ShimRoute } from "./startup-budget-summary.ts";

const root = resolve(import.meta.dir, "../..");
const fixture = join(root, "scripts/perf/fixtures/startup-app");
const samples = join(root, "docs/reviews/perf/startup");
/** The CLI entry the repo's own build path runs: `bun src/cli/index.ts build`. */
const CLI = "src/cli/index.ts";
/** A cold `bun build --compile` is seconds, so the build gets its own budget, never a sample's. */
const BUILD_TIMEOUT_MS = 180_000;

export type BudgetArm = "bare" | "webview-only" | "bridge-static" | "platform" | "app";

/** Round planning lives in `startup-budget-plan.ts`; re-exported so the budget's surface is unchanged. */
export { armOrderForRound, PLAN_ARMS, PRIME_ROUNDS, roundLaunches } from "./startup-budget-plan.ts";

/**
 * The default floor: stock AppKit with an inline page, finished launching under
 * a main menu, the state every real app is in at first window. A floor that skips
 * the launch cannot show crust reaching 10 ms: the finish is work crust must do.
 */
export const BARE_ARM = "bare-launch";

/** The floor before 2026-12-09: ordered front without -finishLaunching or a menu. */
export const LEGACY_BARE_ARM = "bare-inline";

/**
 * The compiled binary the app arm launches: the artefact a user starts, never the
 * dev-mode TypeScript entry. Derived from the fixture's own config so a rename cannot
 * leave a stale path behind.
 */
export const APP_BINARY = join(
	fixture,
	"dist",
	`${fixtureApp.app.name}.app`,
	"Contents/MacOS/crust-app",
);

interface ArmSpec {
	/** The driver under `scripts/perf/` that measures this arm. */
	driver: string;
	/** Extra CLI the driver needs. */
	extra: readonly string[];
}

/**
 * The dev-mode arms: `bare` floor, `platform` old crust scaffold, and the two
 * intermediate arms from `startup-budget-arms-intermediate.ts`. `app` has no
 * driver because it launches the compiled binary above.
 */
export const BUDGET_ARMS = {
	bare: { driver: "startup-bare.ts", extra: [] },
	...INTERMEDIATE_ARM_SPECS,
	platform: { driver: "startup.ts", extra: [] },
} satisfies Record<Exclude<BudgetArm, "app">, ArmSpec>;

interface Sample {
	totalMs: number;
	painted?: boolean;
	/** Stage stamps relative to process start, written by every driver and by the shipped entry. */
	marks?: Record<string, number>;
	/** First frame from after the arm's conditions snapshot, when the sample recorded it. */
	afterSnapshotMs?: number;
	/** rAF callbacks the page counted; the app arm refuses a sample under 1. */
	framesDrawn?: number;
	/** The shim the arm's own process loaded; absent on the bare arm, which loads none. */
	shim?: ShimRoute;
}

/** What one arm run contributed: both origins, and the shim route it took. */
export interface ArmSample {
	totalMs: number;
	afterSnapshotMs: number;
	shim?: ShimRoute;
}

/**
 * Build the app fixture with the repo's own build path once before sampling: preflight, so
 * its seconds never land inside the arm's number.
 * The prebuilt shim is copied in for the build only, so the bundle carries the same library
 * the platform arm loads, not a stale cache entry, and is removed after for a fresh dev tree.
 * A refusal here is a named error, never a quiet return to the dev entry. Returns build output.
 */
export async function buildAppArm(prebuiltShim?: string): Promise<string> {
	const override =
		prebuiltShim === undefined
			? undefined
			: join(fixture, "dist", "native", shimName(process.platform, process.arch));
	try {
		if (override !== undefined && prebuiltShim !== undefined) {
			mkdirSync(dirname(override), { recursive: true });
			copyFileSync(prebuiltShim, override);
		}
		const run = await launch([process.execPath, CLI, "build", "--dir", fixture], {
			timeoutMs: BUILD_TIMEOUT_MS,
		});
		if (run.code !== 0) {
			throw new Error(`crust build exited ${run.code}: ${tail(run.stderr || run.stdout)}`);
		}
		if (!existsSync(APP_BINARY)) {
			throw new Error(`crust build reported success but wrote no binary at ${APP_BINARY}`);
		}
		return `${run.stdout}\n${run.stderr}`;
	} finally {
		if (override !== undefined) rmSync(override, { force: true });
	}
}

/** First frame from after the arm's own conditions snapshot, falling back to its marks. */
function afterSnapshot(sample: Sample): number | undefined {
	if (sample.afterSnapshotMs !== undefined) return sample.afterSnapshotMs;
	const done = sample.marks?.conditionsDone;
	return done === undefined ? undefined : sample.totalMs - done;
}

/**
 * The route one crust sample proves: a record that lost its shim reads as
 * `unreported`, never as a silently passing shipped launch.
 */
export function shimRoute(sample: Pick<Sample, "shim">): ShimRoute {
	return sample.shim ?? { kind: "unreported" };
}

/** Measure one arm once, read its sample, and leave none behind unless `options.keepDir` copies it first. */
export async function measureArm(
	arm: BudgetArm,
	round: number | string,
	stamp: string,
	floor: string = BARE_ARM,
	options: { keepDir?: string; warmup?: boolean; launchFn?: typeof launch } = {},
): Promise<ArmSample> {
	const launchChild = options.launchFn ?? launch;
	const label = `startup-budget-${arm}-${stamp}-${round}`;
	const path = join(samples, `${label}.json`);
	mkdirSync(samples, { recursive: true });
	let kept: string | undefined;
	try {
		const run =
			arm === "app"
				? // Shipped binary started directly (no `open`); its entry writes the sample itself.
					await launchChild([APP_BINARY], {
						cwd: fixture,
						env: appArmEnv(path, label),
					})
				: await launchChild([
						process.execPath,
						join("scripts/perf", BUDGET_ARMS[arm].driver),
						"measure",
						"--label",
						label,
						...(arm === "bare" ? ["--arm", floor] : BUDGET_ARMS[arm].extra),
					]);
		if (run.code !== 0) {
			// Paint timeouts arrive as stacks; keep the refusal line itself so the caller skips by name.
			const output = `${run.stderr}\n${run.stdout}`;
			const paint = output
				.split("\n")
				.find((line) => paintSkipReason(line) !== undefined)
				?.trim()
				.slice(0, 200);
			const why = paint ?? tail(run.stderr || run.stdout);
			throw new Error(`${arm} run ${round} exited ${run.code}: ${why}`);
		}
		const sample = JSON.parse(readFileSync(path, "utf8")) as Sample;
		if (sample.painted === false)
			throw new Error(`${arm} run ${round} never reached first paint`);
		if (
			arm === "app" &&
			(!Number.isFinite(sample.framesDrawn) || (sample.framesDrawn ?? 0) < 1)
		) {
			throw new Error(
				`${arm} run ${round} refused: zero frames drawn (framesDrawn=${String(sample.framesDrawn)})`,
			);
		}
		if (!Number.isFinite(sample.totalMs) || sample.totalMs <= 0) {
			throw new Error(`${arm} run ${round} reported ${sample.totalMs} ms`);
		}
		const afterSnapshotMs = afterSnapshot(sample);
		if (afterSnapshotMs === undefined) {
			throw new Error(`${arm} run ${round} recorded no conditions snapshot`);
		}
		kept = keepSampleCopy(path, label, options.keepDir, options.warmup);
		return {
			totalMs: sample.totalMs,
			afterSnapshotMs,
			...(sample.shim === undefined ? {} : { shim: sample.shim }),
		};
	} finally {
		// A run leaves none unless the kept copy is the sample itself.
		if (kept === undefined || resolve(kept) !== resolve(path)) rmSync(path, { force: true });
	}
}
