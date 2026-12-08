/**
 * The budget's round planning: which arms launch, in what order, and which
 * launch of the pair is kept. Pure ordering policy with no filesystem or
 * process state, split from the arm definitions and drivers in
 * `startup-budget-arms.ts` so each file holds one responsibility.
 */
import type { BudgetArm } from "./startup-budget-arms.ts";

/**
 * One round's launches in order: every arm twice, the first discarded. WebKit
 * reuses its warm process only for the same client kind, so an arm measured right
 * after a different kind pays ~80 ms of one-time process setup and the floor's
 * warm run then reads as app overhead in the paired difference (measured
 * 2026-12-09: bare 333 ms after itself against 417 right after the app, app 366
 * after itself against 420 right after bare). The second launch is the steady
 * state every arm should be compared in.
 */
export function roundLaunches(
	arms: readonly BudgetArm[],
): Array<{ arm: BudgetArm; kept: boolean }> {
	return arms.flatMap((arm) => [
		{ arm, kept: false },
		{ arm, kept: true },
	]);
}
