/**
 * Render one captured startup-budget run as job-summary markdown on stdout.
 *
 * CI runs the budget into a log file, then runs this over it: the numbers a
 * reader needs (app overhead p50/p95, the floor, the shim origin) land in the
 * job summary without opening the log.
 *
 * `--verdict <path>` is the CI policy. A shared runner's wall clock is a shape,
 * never a budget (see `ciVerdict`), so the file carries `measured` or
 * `not-measured` for a step to pass on, and `fail` only for an instrument
 * failure (shim guard, build), which the step must still fail on. The markdown
 * then says NOT MEASURED rather than printing a pass over a number nobody took.
 * Without the flag the renderer keeps the quiet-machine wording, where the
 * exit code is the verdict.
 *
 *   bun scripts/perf/startup-budget-ci-summary.ts --log startup-budget.log --code 1 --verdict startup-budget.verdict
 *   bun scripts/perf/startup-budget-ci-summary.ts --structural --log startup-structural.log --code 0
 */
import { readFileSync, writeFileSync } from "node:fs";
import { cac } from "cac";
import {
	APP_OVERHEAD_P50_CEILING_MS,
	budgetResultFromLog,
	ciVerdict,
	CONTAMINATION_LINE,
	SKIPPED_EXIT,
} from "./startup-budget-gate.ts";
import { formatStructuralSummary } from "./startup-structural-checks.ts";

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

/**
 * The job-summary markdown for one captured budget run. Total by design: a
 * summary formatter that throws would mask the verdict it renders, so a log
 * with no JSON line and no verdict line reads as a failure naming the exit
 * code.
 *
 * `gated: false` is the CI policy: a wall-clock number from a shared runner is
 * reported as a shape, never as a pass or a fail, and a contaminated refusal
 * reads as NOT MEASURED instead of a skip that could be mistaken for coverage.
 * The ceiling is untouched either way; only the quiet-machine run gates it.
 */
export function formatBudgetSummary(
	logText: string,
	exitCode: number,
	{ gated = true }: { gated?: boolean } = {},
): string {
	const lines = logText.split("\n");
	const refused = lines.find((line) => line.includes("startup-budget: REFUSED"));
	const skipped = lines.find((line) => line.includes("startup-budget: SKIPPED"));
	const failed = lines.find(
		(line) => line.includes("startup-budget: FAIL") && !line.includes("REFUSED"),
	);
	const result = budgetResultFromLog(lines);
	const contaminatedLine = lines.find((line) => CONTAMINATION_LINE.test(line));
	const out: string[] = ["## Startup budget (wall clock)", ""];
	if (exitCode === SKIPPED_EXIT || skipped !== undefined) {
		out.push(`SKIPPED (environmental, not a pass): ${skipped ?? "no-paint"}`);
		out.push("No measurement was taken; the budget needs a runner that can paint.");
		return `${out.join("\n")}\n`;
	}
	if (contaminatedLine !== undefined) {
		const load = contaminatedLine.match(/load ([\d.]+) exceeds ([\d.]+)/);
		out.push(
			`NOT MEASURED (contaminated, load ${load?.[1] ?? "unreported"} exceeds ceiling ${load?.[2] ?? "unreported"}): no timing was taken on this runner.`,
		);
		out.push(
			"Reasoning: a hosted macOS runner reads load 5 to 135 against the script's quiet ceiling of 2.",
			"The only two windows that measured (load 7.63 and about 5) read app overhead p50 82.00 and 109.34 ms against the 50 ms ceiling, which is the load and not crust.",
			"Raising the ceiling to clear them would time a loaded machine, and lowering it cannot make this runner quiet.",
			"The script keeps its p50 ceiling for a quiet machine; this job gates the structural checks instead.",
		);
		return `${out.join("\n")}\n`;
	}
	if (exitCode === 2 || refused !== undefined) {
		// The shim guard refuses with a FAIL line, not a REFUSED one; keep its reason.
		out.push(
			`REFUSED (instrument failure, job fails): ${refused ?? failed ?? `exit ${exitCode}`}`,
		);
	} else if (gated && (exitCode !== 0 || failed !== undefined)) {
		out.push(`FAIL: ${failed ?? `startup-budget exited ${exitCode} with no verdict line`}`);
	} else if (failed !== undefined || exitCode === 1) {
		out.push(
			`MEASURED, NOT GATED (informational on a shared runner): ${failed ?? `startup-budget exited ${exitCode}`}`,
		);
	} else {
		out.push(gated ? "PASS" : "MEASURED, NOT GATED (informational on a shared runner)");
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

if (import.meta.main) {
	const cli = cac("startup-budget-ci-summary");
	cli.option("--log <path>", "captured budget log to render", { default: "startup-budget.log" });
	cli.option("--code <n>", "budget exit code (0 pass, 1 over ceiling, 2 refused, 3 skipped)", {
		default: "1",
	});
	cli.option(
		"--verdict <path>",
		"also write measured|not-measured|fail: the CI step gates on this, never on the number",
	);
	cli.option(
		"--structural",
		"render a startup-structural log instead of a wall-clock budget log",
	);
	cli.help();
	const parsed = cli.parse();
	const code = Number(parsed.options.code);
	let log = "";
	try {
		log = readFileSync(String(parsed.options.log ?? "startup-budget.log"), "utf8");
	} catch {
		log = "";
	}
	const verdictPath = typeof parsed.options.verdict === "string" ? parsed.options.verdict : "";
	if (verdictPath !== "") writeFileSync(verdictPath, `${ciVerdict(code, log)}\n`);
	const render = parsed.options.structural
		? formatStructuralSummary
		: (logText: string, exitCode: number) =>
				formatBudgetSummary(logText, exitCode, { gated: verdictPath === "" });
	process.stdout.write(render(log, Number.isInteger(code) ? code : 1));
}
