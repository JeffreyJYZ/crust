import { describe, expect, test } from "bun:test";
import {
	APP_OVERHEAD_P50_CEILING_MS,
	ciVerdict,
	exceedsAppCeiling,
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
	});
});

describe("ciVerdict", () => {
	test("the four logged CI cases never gate a wall clock", () => {
		// Runs 48931124811 and 48926905860 refused; 48927563709 and 48932576196
		// measured 109.34 and 82.00 ms at load about 5 and 7.63, which the job no
		// longer reaches because the quiet ceiling of 2 is not raised to 8.
		expect(
			ciVerdict(REFUSED_EXIT, "startup-budget: REFUSED load 16.14 exceeds 2, contaminated"),
		).toBe("not-measured");
		expect(
			ciVerdict(REFUSED_EXIT, "startup-budget: REFUSED load 104.35 exceeds 2, contaminated"),
		).toBe("not-measured");
		expect(
			ciVerdict(REFUSED_EXIT, "startup-budget: REFUSED load 7.63 exceeds 2, contaminated"),
		).toBe("not-measured");
		expect(
			ciVerdict(REFUSED_EXIT, "startup-budget: REFUSED load 5 exceeds 2, contaminated"),
		).toBe("not-measured");
	});

	test("a measured run is reported, over the ceiling or not", () => {
		const over = `${PASS_LOG}\nstartup-budget: FAIL app overhead p50 82 ms exceeds the 50 ms ceiling`;
		expect(ciVerdict(0, PASS_LOG)).toBe("measured");
		expect(ciVerdict(1, over)).toBe("measured");
	});

	test("an instrument refusal still fails the step", () => {
		const shim = `${PASS_LOG}\nstartup-budget: FAIL app shim compiled: the run measured TinyCC`;
		expect(ciVerdict(REFUSED_EXIT, shim)).toBe("fail");
		expect(ciVerdict(REFUSED_EXIT, "")).toBe("fail");
	});

	test("a paint skip is environmental, not a failure", () => {
		expect(ciVerdict(SKIPPED_EXIT, "startup-budget: SKIPPED no-paint: zero frames")).toBe(
			"not-measured",
		);
	});

	test("an unexpected nonzero exit fails rather than passing silently", () => {
		expect(ciVerdict(7, "boom")).toBe("fail");
	});
});
