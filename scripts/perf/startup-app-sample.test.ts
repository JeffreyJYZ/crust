import { describe, expect, test } from "bun:test";
import type { Conditions, RunConditions } from "./conditions.ts";
import {
	appSample,
	type AppSample,
	NATIVE_MARK_NAMES,
	nativeMarkRecord,
	nativeMarksEnabled,
	paintedFrames,
} from "./startup-app-sample.ts";
import { shimRoute } from "./startup-budget-arms.ts";
import { unshippedArms } from "./startup-budget.ts";

const conditionsAt = (one: number): Conditions => ({
	at: "2026-12-09T00:00:00.000Z",
	load: { one, five: one, fifteen: one },
	bunProcesses: 1,
	probePids: [],
});

const conditions = (): RunConditions => ({
	start: conditionsAt(0.5),
	end: conditionsAt(0.6),
	contaminated: false,
});

const SHIM = {
	kind: "dist" as const,
	path: "/repo/dist/native/libcrust-shim-darwin-arm64.dylib",
	bytes: 1234,
	durationMs: 1.5,
};

const sample = (overrides: Partial<Parameters<typeof appSample>[0]> = {}): AppSample =>
	appSample({
		label: "startup-app-1",
		marks: { processStart: 0, conditionsDone: 40, firstRafAt: 100 },
		totalMs: 100,
		painted: true,
		framesDrawn: 4,
		shim: SHIM,
		conditions: conditions(),
		...overrides,
	});

/** The arm writes JSON and the budget reads it back, so an undefined field is gone. */
const stored = (record: AppSample): AppSample => JSON.parse(JSON.stringify(record)) as AppSample;

describe("the app arm record", () => {
	test("carries the shim route, so the budget can prove a shipped launch", () => {
		const record = stored(sample());
		expect(record.shim).toEqual(SHIM);
		expect(shimRoute(record)).toEqual(SHIM);
		expect(unshippedArms({ platform: { kind: "dist" }, app: shimRoute(record) })).toEqual([]);
	});

	test("a record that lost the shim is refused as unreported", () => {
		const without = { ...stored(sample()), shim: undefined };
		expect(shimRoute(without)).toEqual({ kind: "unreported" });
		expect(unshippedArms({ platform: { kind: "dist" }, app: shimRoute(without) })).toEqual([
			"app",
		]);
	});

	test("a compiled shim is refused, never reported as a budget", () => {
		expect(
			unshippedArms({
				platform: { kind: "dist" },
				app: shimRoute({ shim: { kind: "compiled" } }),
			}),
		).toEqual(["app"]);
	});

	test("keeps both origins and the conditions the run was taken under", () => {
		const record = sample();
		expect(record.totalMs).toBe(100);
		expect(record.afterSnapshotMs).toBe(60);
		expect(record.painted).toBe(true);
		expect(record.conditions).toEqual(conditions());
	});

	test("pins the whole shape the budget and the shipped comparison consume", () => {
		expect(Object.keys(sample()).sort()).toEqual([
			"afterSnapshotMs",
			"conditions",
			"framesDrawn",
			"label",
			"marks",
			"mode",
			"painted",
			"shim",
			"totalMs",
		]);
	});

	test("carries native marks additively, with every budget field still present", () => {
		const nativeMarks = { shimLoaded: 0, loadRequestIssued: 1_500_000 };
		const record = stored(sample({ nativeMarks, nativeOriginOffsetMs: 2.5 }));
		expect(record.nativeMarks).toEqual(nativeMarks);
		expect(record.nativeOriginOffsetMs).toBe(2.5);
		expect(record.totalMs).toBe(100);
		expect(record.afterSnapshotMs).toBe(60);
		expect(record.painted).toBe(true);
		expect(record.framesDrawn).toBe(4);
		expect(record.shim).toEqual(SHIM);
		expect(shimRoute(record)).toEqual(SHIM);
		expect(record.conditions).toEqual(conditions());
		expect(record.marks).toEqual({ processStart: 0, conditionsDone: 40, firstRafAt: 100 });
	});
});

describe("nativeMarksEnabled", () => {
	const both = { CRUST_STARTUP_PROBE_OCCLUSION: "1", CRUST_TEST: "1" };

	test("is off by default and off with either flag alone", () => {
		expect(nativeMarksEnabled({})).toBe(false);
		expect(nativeMarksEnabled({ CRUST_STARTUP_PROBE_OCCLUSION: "1" })).toBe(false);
		expect(nativeMarksEnabled({ CRUST_TEST: "1" })).toBe(false);
	});

	test("is off for any spelling but exactly 1 on either flag", () => {
		expect(nativeMarksEnabled({ ...both, CRUST_TEST: "true" })).toBe(false);
		expect(nativeMarksEnabled({ ...both, CRUST_STARTUP_PROBE_OCCLUSION: "yes" })).toBe(false);
		expect(nativeMarksEnabled({ ...both, CRUST_TEST: "1 " })).toBe(false);
	});

	test("is on only with both flags exactly 1, the occlusion probe pair", () => {
		expect(nativeMarksEnabled(both)).toBe(true);
	});
});

describe("nativeMarkRecord", () => {
	test("a fake monotonic clock yields ordered, non-decreasing marks in C order", () => {
		let tick = 0;
		const record = nativeMarkRecord(() => (tick += 1_000));
		expect(Object.keys(record)).toEqual([...NATIVE_MARK_NAMES]);
		const values = NATIVE_MARK_NAMES.map((name) => record[name] ?? -1);
		expect(values).toEqual([...values].sort((a, b) => a - b));
		expect(values[0]).toBe(1000);
	});

	test("an unset or non-finite delta omits that mark instead of recording it", () => {
		const record = nativeMarkRecord((index) =>
			index === 0 ? -1 : index === 1 ? Number.NaN : index * 1000,
		);
		expect(record.shimLoaded).toBeUndefined();
		expect(record.appLoadEntered).toBeUndefined();
		expect(record.appLoadDone).toBe(2000);
	});
});

describe("paintedFrames", () => {
	test("returns the count a painted page reported", () => {
		expect(paintedFrames({ framesDrawn: 2 })).toBe(2);
	});

	test("refuses zero, missing and negative counts as a suspended window", () => {
		expect(() => paintedFrames({ framesDrawn: 0 })).toThrow(/zero frames drawn/);
		expect(() => paintedFrames({})).toThrow(/zero frames drawn/);
		expect(() => paintedFrames({ framesDrawn: -1 })).toThrow(/zero frames drawn/);
	});
});
