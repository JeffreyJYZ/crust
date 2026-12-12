/**
 * The startup budget's gate, separate from its arithmetic: the app-overhead
 * ceiling that fails a quiet-machine run, the exit code for an environmental
 * paint skip, the CI policy for a shared runner, and the JSON-line reader the
 * job-summary renderers share. `startup-budget-summary.ts` computes the
 * numbers; `startup-budget-ci-summary.ts` renders them; this module decides
 * what a machine may fail on.
 */
import type { Budget } from "./startup-budget-summary.ts";

/**
 * First ceiling for app overhead p50, in ms. A ratchet to be lowered as the
 * number improves, not the objective: `BUDGET_MS` (10) stays the goal in
 * `startup-budget-summary.ts`, and a gate set there is red from birth (the
 * quiet reading is already over it), so nobody trusts or keeps it.
 *
 * The basis is the record in `docs/reviews/perf/17-startup-objective.md` §6:
 * quiet `appOverheadP50` 13.08 ms, and the same tree loaded read 37.31 ms
 * (`15-startup-shipped.md`, start load inside the gate, end load 3.62). That
 * 24 ms spread at accepted loads is machine noise, so the first ceiling sits
 * above the loaded reading: 50 ms is loaded +12.69 ms of headroom and about
 * 3.8x the quiet reading. Lower it (ratchet) as quiet and CI readings improve
 * and hold; never raise it to make a red run green.
 *
 * Only p50 gates. The p95 is reported in the summary and never fails a run:
 * on a loaded runner its spread is the load, not crust, and a run that load
 * makes meaningless is already refused as contaminated (exit 2).
 */
export const APP_OVERHEAD_P50_CEILING_MS = 50;

/** Distinct from pass (0), over-ceiling (1) and refused (2): no paint, nothing measured. */
export const SKIPPED_EXIT = 3;

/**
 * The one line a run refuser prints for ambient load. A shared runner reads it
 * almost always, so it is the fact the CI policy is built around.
 */
export const CONTAMINATION_LINE =
	/startup-budget: REFUSED load [\d.]+ exceeds [\d.]+, contaminated/;

/** Whether the app arm's p50 overhead is over the ceiling. Exactly at it passes. */
export function exceedsAppCeiling(
	result: Pick<Budget, "appOverheadP50">,
	ceiling = APP_OVERHEAD_P50_CEILING_MS,
): boolean {
	return result.appOverheadP50 > ceiling;
}

/**
 * What a CI job may do with one captured run. The wall-clock number is never a
 * CI gate: a hosted runner sits at load 5-135 against a quiet ceiling of 2, and
 * the two readings it did produce under that ceiling (82.00 and 109.34 ms
 * against 50) were the load, not crust. So CI reports a number as a shape and
 * gates only the instrument: `measured` and `not-measured` both pass the step,
 * `fail` (a shim guard or build refusal) fails it.
 *
 * The four logged cases: load 16.14 and 104.35 refuse, and load 7.63 and ~5 now
 * refuse too, because the CI job no longer raises the ceiling to 8 to force a
 * measurement; all four read `not-measured`. A run that does measure under 2
 * reads `measured`, and its p50 is reported beside the ceiling it would gate on
 * a quiet machine.
 */
export type CiVerdict = "measured" | "not-measured" | "fail";

export function ciVerdict(exitCode: number, logText: string): CiVerdict {
	const lines = logText.split("\n");
	if (
		exitCode === SKIPPED_EXIT ||
		lines.some((line) => line.includes("startup-budget: SKIPPED"))
	) {
		return "not-measured";
	}
	if (lines.some((line) => CONTAMINATION_LINE.test(line))) return "not-measured";
	// Any other REFUSED is the shim guard or the app build: an instrument failure.
	if (exitCode === 2 || lines.some((line) => line.includes("startup-budget: REFUSED"))) {
		return "fail";
	}
	if (exitCode === 0 || exitCode === 1) return "measured";
	return "fail";
}

/**
 * The named environmental reason when an arm error says the page never
 * painted, or `undefined` when the error is a real failure. Paint needs a
 * compositor and a drawable window; a runner without either (no GPU path, an
 * occluded webview) produces exactly these refusals from the drivers
 * (`startup-budget-arms.ts`, `startup.ts`, the fixture entry), and none of
 * them is a crust regression, so the run skips instead of failing.
 *
 * A window off every display's current Space is named ahead of the
 * page-level paint words: the probe refuses it by that name inside a short
 * grace (see `probe-space.ts`), and the run is unmeasurable in that
 * desktop state, not a page that failed to paint. The on-screen guard is
 * named ahead of it: that refusal means the wake appeared over the owner's
 * work, a different fact from cannot-paint, and must never read as one.
 */
export function paintSkipReason(error: unknown): string | undefined {
	const message = error instanceof Error ? error.message : String(error);
	if (message.includes("on-screen guard refused")) return "on-screen";
	if (message.includes("not on active space")) return "no-active-space";
	const neverPainted =
		message.includes("zero frames") ||
		message.includes("never reached first paint") ||
		message.includes("no first-frame report") ||
		message.includes("never painted") ||
		message.includes("occlusion disable refused") ||
		message.includes("no report within");
	return neverPainted ? "no-paint" : undefined;
}

/** The one line a paint skip prints, naming the reason. Newlines never survive it. */
export function skipLine(error: unknown): string | undefined {
	const reason = paintSkipReason(error);
	if (reason === undefined) return undefined;
	const message = error instanceof Error ? error.message : String(error);
	const oneLine = message.replace(/\s+/g, " ").trim().slice(0, 300);
	return `startup-budget: SKIPPED ${reason}: ${oneLine}`;
}

/** The budget JSON line from a captured run log, or undefined when the run refused or skipped before it. */
export function budgetResultFromLog(lines: readonly string[]): Record<string, unknown> | undefined {
	for (const line of lines) {
		if (!line.startsWith("{")) continue;
		try {
			const parsed: unknown = JSON.parse(line);
			if (typeof parsed === "object" && parsed !== null) {
				return parsed as Record<string, unknown>;
			}
		} catch {
			continue;
		}
	}
	return undefined;
}
