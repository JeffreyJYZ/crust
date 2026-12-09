import { afterEach, describe, expect, test } from "bun:test";
import { bootMark, bootMarks, bootMarksEnabled, clearBootMarks } from "./boot-marks.ts";

const OCCLUSION = "CRUST_STARTUP_PROBE_OCCLUSION";
const TEST = "CRUST_TEST";

afterEach(() => {
	clearBootMarks();
	delete process.env[OCCLUSION];
	delete process.env[TEST];
});

describe("bootMarksEnabled", () => {
	test("off by default and off with either flag alone", () => {
		expect(bootMarksEnabled({})).toBe(false);
		expect(bootMarksEnabled({ [OCCLUSION]: "1" })).toBe(false);
		expect(bootMarksEnabled({ [TEST]: "1" })).toBe(false);
	});

	test("on only with both flags exactly 1", () => {
		expect(bootMarksEnabled({ [OCCLUSION]: "1", [TEST]: "1" })).toBe(true);
		expect(bootMarksEnabled({ [OCCLUSION]: "true", [TEST]: "1" })).toBe(false);
	});
});

describe("bootMark", () => {
	test("records nothing while the gate is off", () => {
		bootMark("bridgeReady");
		expect(bootMarks()).toEqual({});
	});

	test("records a wall stamp while the gate is on, and copies cannot mutate the record", () => {
		process.env[OCCLUSION] = "1";
		process.env[TEST] = "1";
		bootMark("bridgeReady");
		const copy = bootMarks();
		expect(typeof copy.bridgeReady).toBe("number");
		copy.bridgeReady = -1;
		expect(bootMarks().bridgeReady).not.toBe(-1);
	});
});
