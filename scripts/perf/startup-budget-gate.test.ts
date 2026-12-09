import { describe, expect, test } from "bun:test";
import {
	APP_OVERHEAD_P50_CEILING_MS,
	exceedsAppCeiling,
	formatBudgetSummary,
	SKIPPED_EXIT,
} from "./startup-budget-gate.ts";
import { REFUSED_EXIT } from "./startup-budget-summary.ts";

/** A captured pass, shaped like the quiet reading in 17-startup-objective.md §6. */
const PASS_LOG = [
	"$ bun run scripts/perf/startup-budget.ts --runs 11",
	JSON.stringify({
		floor: "bare-launch",
		bareP50: 404,
		platformP50: 402,
		appP50: 410.3,
		overheadP50: -4.95,
		overheadP95: 41.02,
		appOverheadP50: 13.08,
		appOverheadP95: 132.65,
		shim: {
			platform: { kind: "dist", path: "/repo/dist/native/libcrust-shim-darwin-arm64.dylib" },
			app: { kind: "bundle", path: "/repo/dist/native/libcrust-shim-darwin-arm64.dylib" },
		},
		runs: 11,
		load: 1.96,
	}),
].join("\n");

describe("the app ceiling", () => {
	test("is the first ratchet above the loaded same-tree reading", () => {
		// Quiet 13.08 and loaded 37.31 are the two recorded readings of one tree
		// (17-startup-objective.md §2/§6, 15-startup-shipped.md); the ceiling
		// must clear the loaded one or the gate fails on machine noise alone.
		expect(APP_OVERHEAD_P50_CEILING_MS).toBe(50);
		expect(exceedsAppCeiling({ appOverheadP50: 37.31 })).toBe(false);
	});

	test("passes exactly at the ceiling and fails above it", () => {
		expect(exceedsAppCeiling({ appOverheadP50: APP_OVERHEAD_P50_CEILING_MS })).toBe(false);
		expect(exceedsAppCeiling({ appOverheadP50: APP_OVERHEAD_P50_CEILING_MS + 0.01 })).toBe(
			true,
		);
	});

	test("never gates on p95, however far the tail is out", () => {
		const result = { appOverheadP50: 13.08, appOverheadP95: 132.65 };
		expect(exceedsAppCeiling(result)).toBe(false);
		expect(formatBudgetSummary(PASS_LOG, 0)).toContain("132.65 ms (reported, not gated)");
	});
});

describe("formatBudgetSummary", () => {
	test("a pass shows p50, p95, floor and shim origin without the log", () => {
		const summary = formatBudgetSummary(PASS_LOG, 0);
		expect(summary).toContain("## Startup budget");
		expect(summary).toContain("PASS");
		expect(summary).toContain("app overhead p50: 13.08 ms");
		expect(summary).toContain("ceiling 50 ms, under");
		expect(summary).toContain("floor bare p50: 404 ms (bare-launch)");
		expect(summary).toContain("shim app: bundle (");
		expect(summary).toContain("shim platform: dist (");
		expect(summary).toContain("runs/load: 11 / 1.96");
	});

	test("an over-ceiling run names the ceiling it broke", () => {
		const over = PASS_LOG.replace("13.08", "61.5");
		const summary = formatBudgetSummary(
			`${over}\nstartup-budget: FAIL app overhead p50 61.5 ms exceeds the 50 ms ceiling`,
			1,
		);
		expect(summary).toContain("FAIL");
		expect(summary).toContain("app overhead p50: 61.5 ms (ceiling 50 ms, over)");
	});

	test("a contaminated run renders as a wall-clock skip naming the load", () => {
		const log = "startup-budget: REFUSED load 131 exceeds 8, contaminated";
		const summary = formatBudgetSummary(log, REFUSED_EXIT);
		expect(summary).toContain("SKIPPED wall clock (load 131 exceeds ceiling 8, contaminated)");
		expect(summary).toContain("no timing taken on this runner");
		expect(summary).not.toContain("REFUSED (instrument failure, job fails)");
	});

	test("a shim refusal keeps the numbers beside the refusal", () => {
		const log = `${PASS_LOG}\nstartup-budget: FAIL app shim compiled: the run measured TinyCC`;
		const summary = formatBudgetSummary(log, REFUSED_EXIT);
		expect(summary).toContain("REFUSED (instrument failure, job fails)");
		expect(summary).toContain("app shim compiled");
		expect(summary).toContain("app overhead p50: 13.08 ms");
	});

	test("a paint skip renders as skipped, never as a pass", () => {
		const log = "startup-budget: SKIPPED no-paint: app run 0 never reached first paint";
		const summary = formatBudgetSummary(log, SKIPPED_EXIT);
		expect(summary).toContain("SKIPPED (environmental, not a pass)");
		expect(summary).toContain("no-paint");
		expect(summary).not.toContain("PASS");
	});

	test("a no-active-space skip renders by that name, never as a pass", () => {
		const log =
			"startup-budget: SKIPPED no-active-space: app run 0 exited 1: startup probe: " +
			"window not on active space after creation (isOnActiveSpace=0)";
		const summary = formatBudgetSummary(log, SKIPPED_EXIT);
		expect(summary).toContain("SKIPPED (environmental, not a pass)");
		expect(summary).toContain("no-active-space");
		expect(summary).not.toContain("PASS");
	});

	test("an empty log renders a failure instead of throwing", () => {
		const summary = formatBudgetSummary("", 1);
		expect(summary).toContain("FAIL");
	});
});
