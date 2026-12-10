import { describe, expect, test } from "bun:test";
import type { ArmRun } from "./startup-budget-summary.ts";
import { spanLines, spanOf } from "./startup-budget-arms-intermediate.ts";

const run = (totalMs: number, firstLine: number, conditionsDone: number, entry = false): ArmRun => ({
	totalMs,
	afterSnapshotMs: totalMs - conditionsDone,
	span: spanOf({ [entry ? "entryFirstLine" : "firstLine"]: firstLine, conditionsDone }),
});

describe("spanOf", () => {
	test("reads a driver sample's first line and span start", () => {
		expect(spanOf({ firstLine: 8, conditionsDone: 9 })).toEqual({
			firstMark: 8,
			firstMarkName: "firstLine",
			spanStart: 9,
		});
	});

	test("reads the app sample's entry line", () => {
		expect(spanOf({ entryFirstLine: 6, conditionsDone: 7 })).toEqual({
			firstMark: 6,
			firstMarkName: "entryFirstLine",
			spanStart: 7,
		});
	});

	test("a sample with no marks or no span marks has no span", () => {
		expect(spanOf(undefined)).toBeUndefined();
		expect(spanOf({ firstLine: 8 })).toBeUndefined();
		expect(spanOf({ conditionsDone: 9 })).toBeUndefined();
	});
});

describe("spanLines", () => {
	test("one line per arm with its first line, span start, pre-launch work and count", () => {
		const lines = spanLines({ bare: [run(300, 8, 9), run(310, 10, 11)], app: [run(305, 6, 7, true)] });
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe(
			"startup-budget: span bare firstLine 8 ms -> conditionsDone 9 ms, pre-launch 1 ms, n 2",
		);
		expect(lines[1]).toBe(
			"startup-budget: span app entryFirstLine 6 ms -> conditionsDone 7 ms, pre-launch 1 ms, n 1",
		);
	});

	test("an arm with no kept run or no span prints nothing", () => {
		expect(spanLines({ bare: [] })).toEqual([]);
		expect(spanLines({ bare: [{ totalMs: 1, afterSnapshotMs: 1 }] })).toEqual([]);
	});
});
