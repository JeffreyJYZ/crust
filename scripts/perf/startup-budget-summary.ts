/**
 * The startup budget's arithmetic and verdict: nearest-rank percentiles over paired
 * runs, one overhead per crust arm, and which arm broke the budget.
 */

/** The part of startup crust owns: everything above the AppKit/WebKit floor. */
export const BUDGET_MS = 10;
/** Below this, a p95 is one sample wearing a percentile's name. */
export const MIN_RUNS = 5;
/** Above this 1-minute load average the timings are noise, not measurement. */
export const MAX_LOAD = 2;
/** Raises the ceiling where the machine is shared, as it is on a CI runner. */
export const MAX_LOAD_ENV = "STARTUP_BUDGET_MAX_LOAD";
/** Distinct from a budget failure (1): a refused run measured nothing valid. */
export const REFUSED_EXIT = 2;

/** The configured ceiling, or MAX_LOAD when the variable is unset or unreadable. */
export function maxLoad(env: Record<string, string | undefined> = process.env): number {
	const raw = env[MAX_LOAD_ENV];
	if (raw === undefined || raw.trim() === "") return MAX_LOAD;
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : MAX_LOAD;
}

/**
 * Whether the run must be refused. Only the load read before the first
 * measurement process exists can decide this: once the run is spawning arms,
 * its own processes raise the average, so an end reading cannot be told apart
 * from ambient load.
 */
export function contaminated(load: number, ceiling = MAX_LOAD): boolean {
	return load > ceiling;
}

/** The load a clean run reports: the worst reading it saw, end included, for provenance. */
export function reportedLoad(start: number, end: number): number {
	return Math.round(Math.max(start, end) * 100) / 100;
}

/**
 * The one line a refused run prints. It names the measured load and the word
 * contaminated, and it is never followed by a budget verdict.
 */
export function contaminationLine(load: number, ceiling = MAX_LOAD): string {
	const measured = Math.round(load * 100) / 100;
	return `startup-budget: REFUSED load ${measured} exceeds ${ceiling}, contaminated`;
}

/** One arm run's two origins: process start, and the first line after its conditions snapshot. */
export interface ArmRun {
	/** First frame from process start: the origin every arm has always used. */
	totalMs: number;
	/** First frame from after the arm's own conditions snapshot, so the harness rows drop out. */
	afterSnapshotMs: number;
	/** This arm's first line and its span start, from its own marks; absent when it recorded none. */
	span?: { firstMark: number; firstMarkName: string; spanStart: number };
}

/**
 * The one JSON shape the script prints, and the whole verdict surface. The legacy
 * keys stay next to the new ones: `crustP50` is the platform arm under its old name,
 * and `overheadP50`/`overheadP95` are that arm's overhead over bare. `shim` is the
 * guard that makes a reading self-describing: a compiled entry means the run charged
 * TinyCC to crust and is refused, never reported as a budget. `appPath` names the
 * exact artefact the app arm started, so a reading can never silently be a dev start.
 * The `appAfterSnapshot*` keys repeat the app arm's p50 and overhead from after its
 * conditions snapshot, where both arms carry the same harness rows.
 */
export interface Budget {
	bareP50: number;
	crustP50: number;
	platformP50: number;
	appP50: number;
	overheadP50: number;
	overheadP95: number;
	appOverheadP50: number;
	appOverheadP95: number;
	appAfterSnapshotP50: number;
	appAfterSnapshotOverheadP50: number;
	appAfterSnapshotOverheadP95: number;
	shim: ShimRoutes;
	appPath: string;
	runs: number;
	load: number;
}

/**
 * The shim route one arm's process reported. `compiled` is TinyCC at launch, the
 * measurement artefact the budget refuses; the rest name a prebuilt library.
 */
export interface ShimRoute {
	kind: "bundle" | "dist" | "framework" | "compiled" | "unreported";
	path?: string;
}

/** The crust arms that load a shim; bare is the AppKit floor and loads none. */
export type ShimArm = "platform" | "app";

/** What each crust arm measured, recorded so no reading can hide a compile. */
export type ShimRoutes = Partial<Record<ShimArm, ShimRoute>>;

/**
 * The arm-level guard: every crust arm must have loaded a prebuilt library. An
 * unreported arm counts too, because it cannot prove one; only `compiled` is worse.
 */
export function unshippedArms(routes: ShimRoutes): ShimArm[] {
	return (["platform", "app"] as const).filter((arm) => {
		const kind = routes[arm]?.kind;
		return kind !== "bundle" && kind !== "dist" && kind !== "framework";
	});
}

/** The paired samples: one bare run and one run of each crust arm per round. */
export interface BudgetSamples {
	bare: readonly ArmRun[];
	platform: readonly ArmRun[];
	app: readonly ArmRun[];
}

/** Nearest-rank percentile, the same rule the existing startup summaries use. */
export function percentile(values: readonly number[], q: number): number {
	if (values.length === 0) throw new RangeError("percentile needs at least one sample");
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
}

/** One origin's values across runs, in order, so two arms pair index by index. */
const origin = (runs: readonly ArmRun[], pick: (run: ArmRun) => number): number[] =>
	runs.map((run) => pick(run));

/**
 * Pair each run of one crust arm with the bare run of its round: the overhead is a
 * per-pair difference, so machine drift shared by both arms cancels out.
 */
function overhead(name: string, arm: readonly number[], bare: readonly number[]): number[] {
	if (arm.length !== bare.length) {
		throw new RangeError(
			`paired runs need equal samples: bare ${bare.length}, ${name} ${arm.length}`,
		);
	}
	return arm.map((value, index) => value - (bare[index] ?? 0));
}

export function summarize(
	samples: BudgetSamples,
	load: number,
	appPath: string,
	shim: ShimRoutes = {},
): Budget {
	const { bare, platform, app } = samples;
	if (bare.length < MIN_RUNS) {
		throw new RangeError(
			`at least ${MIN_RUNS} runs are needed to mean anything: got ${bare.length}`,
		);
	}
	const total = (run: ArmRun): number => run.totalMs;
	const after = (run: ArmRun): number => run.afterSnapshotMs;
	const platformOverhead = overhead("platform", origin(platform, total), origin(bare, total));
	const appOverhead = overhead("app", origin(app, total), origin(bare, total));
	const appAfterOverhead = overhead("app", origin(app, after), origin(bare, after));
	return {
		bareP50: percentile(origin(bare, total), 0.5),
		crustP50: percentile(origin(platform, total), 0.5),
		platformP50: percentile(origin(platform, total), 0.5),
		appP50: percentile(origin(app, total), 0.5),
		overheadP50: percentile(platformOverhead, 0.5),
		overheadP95: percentile(platformOverhead, 0.95),
		appOverheadP50: percentile(appOverhead, 0.5),
		appOverheadP95: percentile(appOverhead, 0.95),
		appAfterSnapshotP50: percentile(origin(app, after), 0.5),
		appAfterSnapshotOverheadP50: percentile(appAfterOverhead, 0.5),
		appAfterSnapshotOverheadP95: percentile(appAfterOverhead, 0.95),
		shim,
		appPath,
		runs: bare.length,
		load: Math.round(load * 100) / 100,
	};
}

/** Each crust arm's overhead p95, named, so a failure can say which arm broke it. */
export function armOverheads(result: Budget): Array<{ arm: "platform" | "app"; p95: number }> {
	return [
		{ arm: "platform", p95: result.overheadP95 },
		{ arm: "app", p95: result.appOverheadP95 },
	];
}

/** The arms over the threshold; the budget holds on the worst p95, not the median. */
export function exceededArms(
	result: Budget,
	threshold = BUDGET_MS,
): Array<{ arm: "platform" | "app"; p95: number }> {
	return armOverheads(result).filter(({ p95 }) => p95 > threshold);
}

export function failsBudget(result: Budget, threshold = BUDGET_MS): boolean {
	return exceededArms(result, threshold).length > 0;
}
