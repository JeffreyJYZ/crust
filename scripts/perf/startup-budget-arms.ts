/** One arm of the startup budget per process: each driver is single-shot and writes one sample. */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { APP_BINARY, appFixtureDir as fixture, buildAppArm } from "./startup-budget-app-arm.ts";
import { paintSkipReason } from "./startup-budget-gate.ts";
import { keepSampleCopy } from "./startup-budget-keep.ts";
import { appArmEnv, launch, tail } from "./startup-budget-launch.ts";
import { INTERMEDIATE_ARM_SPECS } from "./startup-budget-arms-intermediate.ts";
import { NoSampleError, wrongStampPathsIn } from "./startup-budget-nosample.ts";

export { NoSampleError } from "./startup-budget-nosample.ts";
import type { ShimRoute } from "./startup-budget-summary.ts";

const root = resolve(import.meta.dir, "../..");
const samples = join(root, "docs/reviews/perf/startup");

export type BudgetArm =
	"bare" | "webview-only" | "bridge-static" | "bridge-primed" | "platform" | "app";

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

/** The app arm's binary and build live in `startup-budget-app-arm.ts`; re-exported so the surface is unchanged. */
export { APP_BINARY, buildAppArm };

interface ArmSpec {
	/** The driver under `scripts/perf/` that measures this arm. */
	driver: string;
	/** Extra CLI the driver needs. */
	extra: readonly string[];
}

/**
 * The dev-mode arms: `bare` floor, `platform` old crust scaffold, and the
 * intermediate arms from `startup-budget-arms-intermediate.ts`. `app` has no
 * driver because it launches the compiled binary from `startup-budget-app-arm.ts`.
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
	/** Probe-only native mark deltas in ns; present only on a gated probe run. */
	nativeMarks?: Record<string, number>;
}

/** The one owner of an arm sample's label: `measureArm` derives it, callers read it back from here. */
export function armLabel(arm: BudgetArm, round: number | string, stamp: string): string {
	return `startup-budget-${arm}-${stamp}-${round}`;
}

/** What one arm run contributed: both origins, and the shim route it took. */
export interface ArmSample {
	totalMs: number;
	afterSnapshotMs: number;
	shim?: ShimRoute;
	marks?: Record<string, number>;
	nativeMarks?: Record<string, number>;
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
	const label = armLabel(arm, round, stamp);
	const path = join(samples, `${label}.json`);
	mkdirSync(samples, { recursive: true });
	const startedAtMs = Date.now();
	let wrongStamp: string[] = [];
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
		if (!existsSync(path)) {
			wrongStamp = wrongStampPathsIn(samples, arm, round, label, startedAtMs);
			throw new NoSampleError({
				arm,
				round,
				expectedLabel: label,
				expectedPath: path,
				wrongStampPaths: wrongStamp,
			});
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
			...(sample.marks === undefined ? {} : { marks: sample.marks }),
			...(sample.nativeMarks === undefined ? {} : { nativeMarks: sample.nativeMarks }),
		};
	} finally {
		for (const stray of wrongStamp) rmSync(stray, { force: true });
		// A run leaves none unless the kept copy is the sample itself.
		if (kept === undefined || resolve(kept) !== resolve(path)) rmSync(path, { force: true });
	}
}
