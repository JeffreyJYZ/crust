/**
 * Render one captured startup-budget run as job-summary markdown on stdout.
 *
 * CI runs the budget into a log file, then runs this over it: the numbers a
 * reader needs (app overhead p50/p95, the floor, the shim origin) land in the
 * job summary without opening the log. The verdict comes from the exit code
 * the caller captured; this script only renders and always exits 0, because a
 * formatter failure must never mask the budget's own verdict.
 *
 *   bun scripts/perf/startup-budget-ci-summary.ts --log startup-budget.log --code 1
 *   bun scripts/perf/startup-budget-ci-summary.ts --structural --log startup-structural.log --code 0
 */
import { readFileSync } from "node:fs";
import { cac } from "cac";
import { formatBudgetSummary } from "./startup-budget-gate.ts";
import { formatStructuralSummary } from "./startup-structural-checks.ts";

if (import.meta.main) {
	const cli = cac("startup-budget-ci-summary");
	cli.option("--log <path>", "captured budget log to render", { default: "startup-budget.log" });
	cli.option("--code <n>", "budget exit code (0 pass, 1 over ceiling, 2 refused, 3 skipped)", {
		default: "1",
	});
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
	const render = parsed.options.structural ? formatStructuralSummary : formatBudgetSummary;
	process.stdout.write(render(log, Number.isInteger(code) ? code : 1));
}
