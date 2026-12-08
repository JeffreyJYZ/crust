import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
	type ArmRun,
	BUDGET_MS,
	contaminated,
	contaminationLine,
	exceededArms,
	failsBudget,
	MAX_LOAD,
	maxLoad,
	MAX_LOAD_ENV,
	MIN_RUNS,
	percentile,
	reportedLoad,
	summarize,
	unshippedArms,
} from "./startup-budget.ts";
import { PAGE } from "./startup-format.ts";

/** Stands in for the compiled binary: the summary must carry whatever path it was given. */
const APP = "/fixture/dist/Startup app arm.app/Contents/MacOS/crust-app";

/** One run with both origins; the same number unless a test separates them. */
const run = (totalMs: number, afterSnapshotMs = totalMs): ArmRun => ({ totalMs, afterSnapshotMs });

const repeat = (value: number, count = MIN_RUNS): ArmRun[] =>
	Array.from({ length: count }, () => run(value));

/** Five rounds of flat samples, every arm offset from bare by its own amount. */
const flat = (bare = 100, platform = 10, app = 20) => ({
	bare: repeat(bare),
	platform: repeat(bare + platform),
	app: repeat(bare + app),
});

describe("percentile", () => {
	test("uses nearest rank on an unsorted sample", () => {
		expect(percentile([40, 10, 30, 20], 0.5)).toBe(20);
		expect(percentile([40, 10, 30, 20], 0.95)).toBe(40);
	});

	test("refuses an empty sample", () => {
		expect(() => percentile([], 0.5)).toThrow(RangeError);
	});
});

describe("summarize", () => {
	test("pairs the runs and computes one overhead per crust arm", () => {
		const result = summarize(flat(), 1.234, APP);
		expect(result).toEqual({
			bareP50: 100,
			crustP50: 110,
			platformP50: 110,
			appP50: 120,
			overheadP50: 10,
			overheadP95: 10,
			appOverheadP50: 20,
			appOverheadP95: 20,
			appAfterSnapshotP50: 120,
			appAfterSnapshotOverheadP50: 20,
			appAfterSnapshotOverheadP95: 20,
			shim: {},
			appPath: APP,
			runs: 5,
			load: 1.23,
		});
	});

	test("carries the app path, so a reading names the artefact it measured", () => {
		const result = summarize(flat(), 0, APP);
		expect(result.appPath).toBe(APP);
	});

	test("the after-snapshot origin drops the harness rows from the overhead", () => {
		// Both arms pay 15 ms of harness before their snapshot; only the app arm is
		// slower after it. The old origin shows 25 ms, the symmetric origin shows 10.
		const samples = {
			bare: repeat(100).map(() => run(115, 100)),
			platform: repeat(110).map(() => run(125, 110)),
			app: repeat(140).map(() => run(140, 110)),
		};
		const result = summarize(samples, 0, APP);
		expect(result.appOverheadP50).toBe(25);
		expect(result.appAfterSnapshotOverheadP50).toBe(10);
		expect(result.appAfterSnapshotP50).toBe(110);
	});

	test("refuses a sample too small to be meaningful", () => {
		const small = flat();
		small.bare = repeat(100, MIN_RUNS - 1);
		expect(() => summarize(small, 0, APP)).toThrow(RangeError);
		expect(() => summarize(small, 0, APP)).toThrow(String(MIN_RUNS));
	});

	test("refuses an unpaired arm", () => {
		const short = flat();
		short.platform = repeat(110, MIN_RUNS + 1);
		expect(() => summarize(short, 0, APP)).toThrow(/platform/);
		const missing = flat();
		missing.app = [];
		expect(() => summarize(missing, 0, APP)).toThrow(/app/);
	});
});

describe("failsBudget", () => {
	test("passes exactly at the threshold", () => {
		const result = summarize(flat(100, BUDGET_MS, BUDGET_MS), 0, APP);
		expect(result.overheadP95).toBe(BUDGET_MS);
		expect(result.appOverheadP95).toBe(BUDGET_MS);
		expect(failsBudget(result)).toBe(false);
	});

	test("fails above the threshold, judged on the tail not the median", () => {
		const samples = flat();
		samples.platform = [100, 100, 100, 100, 100 + BUDGET_MS + 20].map((value) => run(value));
		const result = summarize(samples, 0, APP);
		expect(result.overheadP50).toBe(0);
		expect(result.overheadP95).toBe(BUDGET_MS + 20);
		expect(failsBudget(result)).toBe(true);
	});

	test("fails on the app arm alone, and names it", () => {
		const result = summarize(flat(100, 0, BUDGET_MS + 5), 0, APP);
		expect(result.overheadP95).toBe(0);
		expect(failsBudget(result)).toBe(true);
		expect(exceededArms(result).map(({ arm }) => arm)).toEqual(["app"]);
	});

	test("names every arm over the threshold", () => {
		const result = summarize(flat(100, BUDGET_MS + 1, BUDGET_MS + 2), 0, APP);
		expect(exceededArms(result).map(({ arm }) => arm)).toEqual(["platform", "app"]);
	});
});

describe("the load guard", () => {
	test("refuses a load over the ceiling and proceeds under it", () => {
		expect(contaminated(MAX_LOAD + 0.01)).toBe(true);
		expect(contaminated(MAX_LOAD)).toBe(false);
		expect(contaminated(0.4)).toBe(false);
	});

	test("a quiet start with a raised end load still passes", () => {
		// Eleven paired rounds launch 22 app processes, so the end average is the
		// run's own load: it is reported, never judged.
		const start = 1.98;
		const end = 2.15;
		expect(contaminated(start)).toBe(false);
		expect(reportedLoad(start, end)).toBe(2.15);
	});

	test("names the measured load and contaminated in the refusal line", () => {
		const line = contaminationLine(8.126, MAX_LOAD);
		expect(line).toContain("8.13");
		expect(line).toContain("contaminated");
		expect(line).not.toContain("\n");
	});

	test("reads the ceiling from the environment, defaulting when absent or bad", () => {
		expect(maxLoad({})).toBe(MAX_LOAD);
		expect(maxLoad({ [MAX_LOAD_ENV]: "8" })).toBe(8);
		expect(maxLoad({ [MAX_LOAD_ENV]: "nope" })).toBe(MAX_LOAD);
	});
});

describe("the shim guard", () => {
	test("records the route each crust arm reported", () => {
		const result = summarize(flat(), 0, APP, {
			platform: { kind: "dist", path: "/repo/dist/native/libcrust-shim-darwin-arm64.dylib" },
			app: { kind: "framework", path: "/repo/dist/native/libcrust-shim-darwin-arm64.dylib" },
		});
		expect(result.shim.platform?.kind).toBe("dist");
		expect(result.shim.app?.kind).toBe("framework");
		expect(unshippedArms(result.shim)).toEqual([]);
	});

	test("names a crust arm that compiled at launch", () => {
		expect(unshippedArms({ platform: { kind: "compiled" }, app: { kind: "dist" } })).toEqual([
			"platform",
		]);
	});

	test("an unreported arm cannot prove a shipped launch", () => {
		expect(
			unshippedArms({ platform: { kind: "compiled" }, app: { kind: "unreported" } }),
		).toEqual(["platform", "app"]);
		expect(unshippedArms({ platform: { kind: "bundle" }, app: { kind: "framework" } })).toEqual(
			[],
		);
	});
});

describe("the app fixture", () => {
	test("loads the same anchor page as the platform arm", async () => {
		const fixture = join(import.meta.dir, "fixtures/startup-app/public/index.html");
		expect(await Bun.file(fixture).text()).toBe(PAGE);
	});
});
