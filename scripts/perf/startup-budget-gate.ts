/**
 * The startup budget's gate, separate from its arithmetic: the app-overhead
 * ceiling that fails a run, the exit code for an environmental paint skip, and
 * the job-summary rendering CI prints. `startup-budget-summary.ts` computes the
 * numbers; this module decides what a machine may fail on.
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

/** Whether the app arm's p50 overhead is over the ceiling. Exactly at it passes. */
export function exceedsAppCeiling(
	result: Pick<Budget, "appOverheadP50">,
	ceiling = APP_OVERHEAD_P50_CEILING_MS,
): boolean {
	return result.appOverheadP50 > ceiling;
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

const round2 = (value: number): number => Math.round(value * 100) / 100;

function numberField(record: Record<string, unknown>, key: string): number | undefined {
	const value = record[key];
	return typeof value === "number" && Number.isFinite(value) ? round2(value) : undefined;
}

function shimText(routes: unknown, arm: string): string {
	if (typeof routes !== "object" || routes === null) return "unreported";
	const route = (routes as Record<string, unknown>)[arm];
	if (typeof route !== "object" || route === null) return "unreported";
	const record = route as Record<string, unknown>;
	const kind = typeof record.kind === "string" ? record.kind : "unreported";
	return typeof record.path === "string" ? `${kind} (${record.path})` : kind;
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

/**
 * The job-summary markdown for one captured budget run. Total by design: a
 * summary formatter that throws would mask the verdict it renders, so a log
 * with no JSON line and no verdict line reads as a failure naming the exit
 * code. Numbers come from the JSON the script printed; the exit code comes
 * from the caller, which owns what 3 (skipped) means for the job.
 */
export function formatBudgetSummary(logText: string, exitCode: number): string {
	const lines = logText.split("\n");
	const refused = lines.find((line) => line.includes("startup-budget: REFUSED"));
	const skipped = lines.find((line) => line.includes("startup-budget: SKIPPED"));
	const failed = lines.find(
		(line) => line.includes("startup-budget: FAIL") && !line.includes("REFUSED"),
	);
	const result = budgetResultFromLog(lines);
	const contaminatedLine = lines.find((line) =>
		/startup-budget: REFUSED load [\d.]+ exceeds [\d.]+, contaminated/.test(line),
	);
	const out: string[] = ["## Startup budget (wall clock)", ""];
	if (exitCode === SKIPPED_EXIT || skipped !== undefined) {
		out.push(`SKIPPED (environmental, not a pass): ${skipped ?? "no-paint"}`);
		out.push("No measurement was taken; the budget needs a runner that can paint.");
		return `${out.join("\n")}\n`;
	}
	if (contaminatedLine !== undefined) {
		const load = contaminatedLine.match(/load ([\d.]+) exceeds ([\d.]+)/);
		out.push(
			`SKIPPED wall clock (load ${load?.[1] ?? "unreported"} exceeds ceiling ${load?.[2] ?? "unreported"}, contaminated): no timing taken on this runner.`,
		);
		out.push(
			"Reasoning: GitHub macOS runners read load 80-135 here, far over the script ceiling.",
			"Gating the wall clock there is red forever; raising the ceiling would time a loaded machine.",
			"The script keeps its p50 ceiling for a quiet machine. This job gates the structural checks instead.",
		);
		return `${out.join("\n")}\n`;
	}
	if (exitCode === 2 || refused !== undefined) {
		// The shim guard refuses with a FAIL line, not a REFUSED one; keep its reason.
		out.push(
			`REFUSED (instrument failure, job fails): ${refused ?? failed ?? `exit ${exitCode}`}`,
		);
	} else if (exitCode !== 0 || failed !== undefined) {
		out.push(`FAIL: ${failed ?? `startup-budget exited ${exitCode} with no verdict line`}`);
	} else {
		out.push("PASS");
	}
	if (result !== undefined) {
		const floor = typeof result.floor === "string" ? result.floor : "unreported";
		const appP50 = numberField(result, "appOverheadP50");
		const ceiling =
			appP50 === undefined
				? `ceiling ${APP_OVERHEAD_P50_CEILING_MS} ms`
				: `ceiling ${APP_OVERHEAD_P50_CEILING_MS} ms, ${appP50 > APP_OVERHEAD_P50_CEILING_MS ? "over" : "under"}`;
		out.push(
			"",
			`- app overhead p50: ${appP50 ?? "unreported"} ms (${ceiling})`,
			`- app overhead p95: ${numberField(result, "appOverheadP95") ?? "unreported"} ms (reported, not gated)`,
			`- floor bare p50: ${numberField(result, "bareP50") ?? "unreported"} ms (${floor})`,
			`- app p50: ${numberField(result, "appP50") ?? "unreported"} ms`,
			`- platform overhead p50/p95: ${numberField(result, "overheadP50") ?? "unreported"} / ${numberField(result, "overheadP95") ?? "unreported"} ms (reported, not gated)`,
			`- shim app: ${shimText(result.shim, "app")}`,
			`- shim platform: ${shimText(result.shim, "platform")}`,
			`- runs/load: ${numberField(result, "runs") ?? "unreported"} / ${numberField(result, "load") ?? "unreported"}`,
		);
		const segments = result.segments;
		if (Array.isArray(segments)) {
			for (const segment of segments) {
				if (typeof segment !== "object" || segment === null) continue;
				const row = segment as Record<string, unknown>;
				const name = typeof row.name === "string" ? row.name : "segment";
				out.push(
					`- segment ${name}: ${numberField(row, "fromP50") ?? "unreported"} -> ${numberField(row, "toP50") ?? "unreported"} ms, delta ${numberField(row, "deltaP50") ?? "unreported"} ms (load ${numberField(row, "load") ?? "unreported"})`,
				);
			}
		}
	} else {
		out.push("No measurement line was printed; see the log for the refusal or failure.");
	}
	return `${out.join("\n")}\n`;
}
