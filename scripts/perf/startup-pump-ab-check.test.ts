import { describe, expect, test } from "bun:test";
import {
	firstPumpAfterLoad,
	REQUIRED_MARKS,
	SEGMENTS,
	SEGMENT_HEADER,
	segmentMs,
	validateSample,
} from "./startup-pump-ab-check.ts";
import { dialEnvRefusal, envRefusal, loadCeiling, loadRefusal } from "./startup-pump-ab-env.ts";

const MS = 1_000_000;

/** Platform-order marks in ns, pump placed per cell by each fixture below. */
const platformMarks = (pumpMs: number): Record<string, number> => ({
	appLoadDone: 1 * MS,
	firstPumpEntered: pumpMs * MS,
	windowNewEntered: 2 * MS,
	windowCreated: 3 * MS,
	webviewCreated: 4 * MS,
	loadRequestEntered: 5 * MS,
	loadRequestBuilt: 6 * MS,
	loadRequestIssued: 7 * MS,
	firstFrameReportReceived: 20 * MS,
});

const deferSample = { nativeMarks: platformMarks(8) };
const controlSample = { nativeMarks: platformMarks(1.5) };
const deferCell = { name: "defer", defer: true, fast: false };
const controlCell = { name: "control", defer: false, fast: false };
const where = "cell=defer seq=3 warmup=false label=x";

describe("validateSample accepts the platform path in both cells", () => {
	test("a defer sample whose pump follows the load is pooled", () => {
		expect(validateSample(deferCell, deferSample, where)).toBeUndefined();
		expect(firstPumpAfterLoad(deferSample)).toBe(true);
	});

	test("a control sample whose pump precedes the window is pooled", () => {
		expect(validateSample(controlCell, controlSample, where)).toBeUndefined();
		expect(firstPumpAfterLoad(controlSample)).toBe(false);
	});
});

describe("validateSample refuses a fallback release", () => {
	test("a pump before the first window names the fallback and the await", () => {
		const sample = { nativeMarks: platformMarks(1.5) };
		const refused = validateSample(deferCell, sample, where);
		expect(refused).toContain("REFUSED");
		expect(refused).toContain("fallback release before the first window");
		expect(refused).toContain("firstPumpEntered precedes windowNewEntered");
		expect(refused).toContain(where);
	});

	test("a pump after the window but before the load names the fallback", () => {
		const sample = { nativeMarks: platformMarks(6.5) };
		const refused = validateSample(deferCell, sample, where);
		expect(refused).toContain("fallback release");
		expect(refused).toContain("not after loadRequestIssued");
		expect(refused).toContain("load path");
	});

	test("a control sample whose pump follows the load did not run control", () => {
		const refused = validateSample(controlCell, deferSample, where);
		expect(refused).toContain("control pump order");
	});
});

describe("validateSample refuses samples off the platform path", () => {
	test("a raw shim window puts webviewCreated before windowNewEntered", () => {
		const marks = platformMarks(8);
		marks.webviewCreated = 1.2 * MS;
		const refused = validateSample(deferCell, { nativeMarks: marks }, where);
		expect(refused).toContain("not the platform createWindow path");
		expect(refused).toContain("windowCreated !< webviewCreated");
	});
});

describe("validateSample refuses missing marks by name", () => {
	test("one absent mark refuses naming it, never a subset p50", () => {
		const marks = platformMarks(8);
		delete marks.loadRequestIssued;
		const refused = validateSample(deferCell, { nativeMarks: marks }, where);
		expect(refused).toContain("missing native mark(s) loadRequestIssued");
	});

	test("absent nativeMarks refuses naming every required mark", () => {
		const refused = validateSample(deferCell, {}, where);
		expect(refused).toContain("missing native marks");
		for (const name of REQUIRED_MARKS) expect(refused).toContain(name);
	});
});

describe("segments", () => {
	test("the negative-by-construction pump segments are gone, the kept four stay", () => {
		expect(SEGMENTS).not.toContainEqual(["appLoadDone", "firstPumpEntered"]);
		expect(SEGMENTS).not.toContainEqual(["firstPumpEntered", "windowNewEntered"]);
		expect(SEGMENTS).toEqual([
			["windowNewEntered", "windowCreated"],
			["windowCreated", "loadRequestIssued"],
			["appLoadDone", "loadRequestIssued"],
			["loadRequestIssued", "firstFrameReportReceived"],
		]);
	});

	test("the header says why the pump segments are dropped", () => {
		expect(SEGMENT_HEADER).toContain("negative by construction");
		expect(SEGMENT_HEADER).toContain("the pump position is the treatment");
	});

	test("every kept segment is non-negative in both cells", () => {
		for (const sample of [deferSample, controlSample]) {
			for (const [from, to] of SEGMENTS) {
				const value = segmentMs(sample, from, to);
				expect(value).toBeDefined();
				expect(value ?? -1).toBeGreaterThanOrEqual(0);
			}
		}
	});
});

describe("per-launch load gate", () => {
	test("a launch over the ceiling refuses naming load, ceiling and launch", () => {
		const loads = [0.5, 3.1, 0.4];
		const refusals = loads
			.map((load, index) => loadRefusal(load, 2, `cell=defer seq=${index + 1}`))
			.filter((line) => line !== undefined);
		expect(refusals).toHaveLength(1);
		expect(refusals[0]).toContain("seq=2");
		expect(refusals[0]).toContain("load 3.10");
		expect(refusals[0]).toContain("over the 2 ceiling");
	});

	test("a load exactly at the ceiling passes, as the budget reads it", () => {
		expect(loadRefusal(2, 2, "start")).toBeUndefined();
		expect(loadRefusal(1.99, 2, "start")).toBeUndefined();
	});
});

describe("env handling", () => {
	test("an invalid dial value refuses loudly naming variable and value", () => {
		const defer = dialEnvRefusal({ CRUST_DEFER_FIRST_PUMP_TICK: "yes" });
		expect(defer).toContain("REFUSED");
		expect(defer).toContain("CRUST_DEFER_FIRST_PUMP_TICK");
		expect(defer).toContain('"yes"');
		const fast = dialEnvRefusal({ CRUST_FAST_BOOT_PUMP: "true" });
		expect(fast).toContain("CRUST_FAST_BOOT_PUMP");
		expect(fast).toContain('"true"');
	});

	test("exactly 1 or unset passes for both dials", () => {
		expect(dialEnvRefusal({})).toBeUndefined();
		expect(
			dialEnvRefusal({ CRUST_DEFER_FIRST_PUMP_TICK: "1", CRUST_FAST_BOOT_PUMP: "1" }),
		).toBeUndefined();
	});

	test("an invalid load ceiling env refuses instead of silently meaning 2.0", () => {
		expect(envRefusal({ STARTUP_BUDGET_MAX_LOAD: "banana" })).toContain(
			"STARTUP_BUDGET_MAX_LOAD",
		);
		expect(envRefusal({ STARTUP_BUDGET_MAX_LOAD: "" })).toContain("REFUSED");
		expect(() => loadCeiling({ STARTUP_BUDGET_MAX_LOAD: "banana" })).toThrow(/REFUSED/);
	});

	test("the ceiling defaults to 2.0 and parses a valid override", () => {
		expect(loadCeiling({})).toBe(2);
		expect(loadCeiling({ STARTUP_BUDGET_MAX_LOAD: "3.5" })).toBe(3.5);
		expect(envRefusal({ STARTUP_BUDGET_MAX_LOAD: "3.5" })).toBeUndefined();
	});
});
