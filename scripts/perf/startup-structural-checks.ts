/**
 * The load-insensitive half of the startup job: the structural checks CI can
 * gate on a runner whose wall clock is meaningless. Pure verdicts and
 * rendering live here; `startup-structural.ts` does the building and
 * launching, and `startup-module-count.ts` counts.
 */
import { budgetResultFromLog, paintSkipReason } from "./startup-budget-gate.ts";

/**
 * The line a shipped build prints when bytecode refused the entry graph for
 * top-level await and it fell back to a plain compile (`a6323c89`, in #218,
 * `src/packaging/build-compile.ts`). Its presence in the fixture
 * build output is the regression: the entry gain the objective paid for is
 * gone and first launch pays source evaluation again.
 */
export const BYTECODE_FALLBACK_LINE = "bytecode  the entry uses top-level await";

/** Whether a build output shows the plain-compile fallback instead of bytecode. */
export function bytecodeFellBack(buildOutput: string): boolean {
	return buildOutput.includes(BYTECODE_FALLBACK_LINE);
}

/**
 * Ceiling for modules evaluated before the fixture entry's first line,
 * counted by `startup-module-count.ts`. A ratchet to be lowered as the graph
 * improves, like `APP_OVERHEAD_P50_CEILING_MS`. Basis, re-measured on current
 * main after #218/#220 landed: the static counter reads 89 modules for the
 * fixture entry; #218 stamped 100 on the compiled entry (87 before the
 * occlusion probe modules joined the graph, 261 before the entry fixes).
 * 110 sits over both readings: +21 over the counter, +10 over the stamp.
 */
export const MODULE_COUNT_CEILING = 110;

/** Whether a module count is over the ceiling. Exactly at it passes. */
export function exceedsModuleCeiling(count: number, ceiling = MODULE_COUNT_CEILING): boolean {
	return count > ceiling;
}

/** What one binary-start probe observed, in the only terms the verdict needs. */
export interface BinaryStartInput {
	/** Process exit code, or null when the launcher reports a signal death. */
	code: number | null;
	/** Combined child output, searched for a paint refusal. */
	output: string;
	/** Whether a sample file proved at least one frame drew. */
	painted: boolean;
	/** Whether the launcher killed the process at its timeout. */
	timedOut: boolean;
	/** Whether a window session exists to start a windowed binary in. */
	windowAvailable: boolean;
}

/**
 * Classify a binary-start probe. Starting means the process got past module
 * evaluation into its run loop: a painted sample, a paint refusal after its
 * own timeout, a clean exit, or still running when the launcher killed it
 * all prove that. A paint refusal is `started` with paint `skipped`, never a
 * pass for paint and never a failure of the start check.
 */
export function classifyBinaryStart(input: BinaryStartInput): {
	started: "yes" | "skipped" | "no";
	paint: string;
} {
	if (!input.windowAvailable) return { started: "skipped", paint: "skipped" };
	if (input.painted) return { started: "yes", paint: "drawn" };
	const reason = paintSkipReason(input.output);
	if (reason !== undefined) return { started: "yes", paint: `skipped:${reason}` };
	if (input.timedOut) return { started: "yes", paint: "skipped" };
	if (input.code === 0) return { started: "yes", paint: "skipped" };
	return { started: "no", paint: "unmeasured" };
}

function stringField(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	return typeof value === "string" ? value : "unreported";
}

function numberField(record: Record<string, unknown>, key: string): number | undefined {
	const value = record[key];
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * The job-summary markdown for one captured structural run. Total like the
 * wall-clock renderer: no structural JSON line renders as a failure naming
 * the exit code and any `startup-structural: FAIL` line, never a throw.
 */
export function formatStructuralSummary(logText: string, exitCode: number): string {
	const lines = logText.split("\n");
	const failedLine = lines.find((line) => line.includes("startup-structural: FAIL"));
	const result = budgetResultFromLog(lines);
	const out: string[] = ["## Startup structural checks", ""];
	if (result === undefined) {
		out.push(
			`FAIL: ${failedLine ?? `startup-structural exited ${exitCode} with no result line`}`,
		);
		return `${out.join("\n")}\n`;
	}
	const modules = numberField(result, "modules");
	const fellBack = result.bytecodeFellBack === true;
	const started = stringField(result, "binaryStarted");
	const paint = stringField(result, "paint");
	const overModules = modules !== undefined && exceedsModuleCeiling(modules);
	const problems: string[] = [];
	if (fellBack) problems.push("bytecode fell back to a plain compile");
	if (started === "no") problems.push("built binary did not start");
	if (overModules) problems.push("module count over ceiling");
	if (exitCode !== 0 && problems.length === 0) {
		problems.push(failedLine ?? `startup-structural exited ${exitCode}`);
	}
	out.push(problems.length === 0 ? "PASS (structural checks)" : `FAIL: ${problems.join("; ")}`);
	out.push(
		"",
		`- bytecode fallback line: ${fellBack ? "PRESENT in build output (plain compile)" : "absent from build output"}`,
		`- module count before entry first line: ${modules ?? "unreported"} (ceiling ${MODULE_COUNT_CEILING})`,
		`- built binary starts: ${started}`,
	);
	if (paint.startsWith("skipped")) {
		const reason = paint.startsWith("skipped:") ? paint.slice("skipped:".length) : "no-paint";
		out.push(`- paint: SKIPPED (${reason}, environmental, neither pass nor fail)`);
	} else if (paint === "drawn") {
		out.push("- paint: drawn");
	} else {
		out.push(`- paint: ${paint}`);
	}
	out.push(
		"- wall clock: gated only on a quiet machine; see the wall-clock section for this runner's load verdict",
	);
	return `${out.join("\n")}\n`;
}
