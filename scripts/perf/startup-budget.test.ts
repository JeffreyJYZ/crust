import { describe, expect, test } from "bun:test";
import { BUDGET_MS, failsBudget, MIN_RUNS, percentile, summarize } from "./startup-budget.ts";

const repeat = (value: number, count = MIN_RUNS): number[] =>
	Array.from({ length: count }, () => value);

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
	test("pairs the runs and computes the overhead", () => {
		const result = summarize([100, 110, 120, 130, 140], [105, 115, 125, 135, 145], 1.234);
		expect(result).toEqual({
			bareP50: 120,
			crustP50: 125,
			overheadP50: 5,
			overheadP95: 5,
			runs: 5,
			load: 1.23,
		});
	});

	test("refuses a sample too small to be meaningful", () => {
		const small = repeat(100, MIN_RUNS - 1);
		expect(() => summarize(small, small, 0)).toThrow(RangeError);
		expect(() => summarize(small, small, 0)).toThrow(String(MIN_RUNS));
	});

	test("refuses unpaired samples", () => {
		expect(() => summarize(repeat(100), repeat(100, MIN_RUNS + 1), 0)).toThrow(RangeError);
	});
});

describe("failsBudget", () => {
	test("passes exactly at the threshold", () => {
		const result = summarize(repeat(100), repeat(100 + BUDGET_MS), 0);
		expect(result.overheadP95).toBe(BUDGET_MS);
		expect(failsBudget(result)).toBe(false);
	});

	test("fails above the threshold, judged on the tail not the median", () => {
		const crust = [100, 100, 100, 100, 100 + BUDGET_MS + 20];
		const result = summarize(repeat(100), crust, 0);
		expect(result.overheadP50).toBe(0);
		expect(result.overheadP95).toBe(BUDGET_MS + 20);
		expect(failsBudget(result)).toBe(true);
	});
});
