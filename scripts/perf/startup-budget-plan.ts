/**
 * The budget's round planning: which arms launch, in what order, and which
 * launch of the pair is kept. Pure ordering policy with no filesystem or
 * process state, split from the arm definitions and drivers in
 * `startup-budget-arms.ts` so each file holds one responsibility.
 */
import type { BudgetArm } from "./startup-budget-arms.ts";

/**
 * Rounds discarded before measuring starts. Session-start costs land on the
 * first launches: the app binary is rebuilt before every run and its first
 * exec records ~25 ms to its entry line against ~6 ms warm, and a long-idle
 * session adds a WebKit service spawn inside the first app launch's
 * window-create interval. Warm-up pairs absorbed both in the kept set across
 * the sessions measured 2026-12-09, but discarding the whole first round
 * takes the session-start step out of the kept set instead of relying on
 * that absorption. Cost: one round of launches (12 at six arms).
 */
export const PRIME_ROUNDS = 1;

/**
 * Every arm the budget launches, in chain order: floor, the intermediate
 * arms, the dev platform arm, then the shipped app. The segment chain in
 * `startup-budget-arms-intermediate.ts` is this list without `platform`.
 */
export const PLAN_ARMS: readonly BudgetArm[] = [
	"bare",
	"webview-only",
	"bridge-static",
	"bridge-primed",
	"platform",
	"app",
];

/**
 * One kept round's launch order: `PLAN_ARMS` rotated by the kept round, so
 * over six rounds each arm takes each position once. A prime round (kept
 * round < 0) uses the unrotated order and keeps nothing either way.
 */
export function armOrderForRound(keptRound: number): readonly BudgetArm[] {
	if (keptRound < 0) return PLAN_ARMS;
	const shift = keptRound % PLAN_ARMS.length;
	return [...PLAN_ARMS.slice(shift), ...PLAN_ARMS.slice(0, shift)];
}

/**
 * One round's launches in order: every arm twice, the first discarded. WebKit
 * reuses its warm process only for the same client kind, so an arm measured
 * right after a different kind pays ~80 ms of one-time process setup and the
 * floor's warm run then reads as app overhead in the paired difference
 * (measured 2026-12-09: bare 333 ms after itself against 417 right after the
 * app, app 366 after itself against 420 right after bare). The second launch
 * is the steady state every arm should be compared in.
 *
 * The kinds, measured with `--keep` samples (2026-12-09, three 11-round runs):
 * bare and platform share a kind (both are bun-hosted drivers; a bare
 * warm-up after a platform launch is warm at 330-337 ms, a platform warm-up
 * after bare is warm at 339-366 ms), and the compiled app binary is the other
 * kind (bare/platform warm-ups after an app launch pay the cold cost,
 * 402-439 ms, in the navigation/first-frame segment only). A prime round
 * keeps nothing: every launch is a discarded warm-up.
 */
export function roundLaunches(
	arms: readonly BudgetArm[],
	prime = false,
): Array<{ arm: BudgetArm; kept: boolean }> {
	return arms.flatMap((arm) => [
		{ arm, kept: false },
		{ arm, kept: prime ? false : true },
	]);
}
