import { describe, expect, test } from "bun:test";
import { METAL_FIX_AT, staleReason } from "./hold.ts";
import { parseMetalSweeps, parseWebkitSweep } from "./sweep-sources.ts";
import { summarize, verdictLines } from "./sweep-table.ts";

const LADDER = {
	kind: "batched",
	count: 500,
	frames: 300,
	costP50: 9,
	costP95: 9,
	over16: 0,
	over33: 0,
};
const BATCHED = {
	kind: "batched",
	count: 2000,
	frames: 300,
	costP50: 2,
	costP95: 3,
	over16: 0,
	over33: 0,
};
const UNBATCHED = {
	kind: "unbatched",
	count: 2000,
	frames: 300,
	costP50: 3,
	costP95: 4,
	over16: 0,
	over33: 0,
};

const webkitSweep = (at: string, p50s: [number, number]) => ({
	at,
	window: { backing: [1800, 1200] },
	spec: {
		variants: { batched: { drawCallsPerFrame: 7 }, unbatched: { drawCallsPerFrame: 2006 } },
	},
	rows: [LADDER, { ...BATCHED, costP50: p50s[0] }, { ...UNBATCHED, costP50: p50s[1] }],
});

const metalSweep = (startedAt: string, p50: number) => ({
	index: 1,
	surface: "1800x1200",
	startedAt,
	rows: [
		{
			mode: "cost",
			row: "batched",
			at: startedAt,
			surface: "1800x1200",
			wallP50Ms: p50,
			wallP95Ms: p50 + 1,
			frames: 300,
			over16Ms: 0,
			over33Ms: 0,
			drawCalls: 7,
		},
		{
			mode: "cost",
			row: "unbatched",
			at: startedAt,
			surface: "1800x1200",
			wallP50Ms: p50 + 0.5,
			wallP95Ms: p50 + 1.5,
			frames: 300,
			over16Ms: 0,
			over33Ms: 0,
			drawCalls: 2007,
		},
	],
});

describe("sweep sources", () => {
	test("WebKit takes the 2000-sprite row and the backing size, not the ladder", () => {
		const samples = parseWebkitSweep(webkitSweep("2026-12-10T14:04:11Z", [2, 3]));
		expect(samples.map((s) => s.variant)).toEqual(["batched", "unbatched"]);
		expect(samples.every((s) => s.size === "1800x1200")).toBe(true);
		expect(samples[0]?.drawCalls).toBe(7);
		expect(samples[1]?.drawCalls).toBe(2006);
	});

	test("Metal reads rows from sweeps[], with each row's own at", () => {
		const samples = parseMetalSweeps({ sweeps: [metalSweep("2026-12-10T14:06:44Z", 1.5)] });
		expect(samples).toHaveLength(2);
		expect(samples[0]?.stack).toBe("metal");
		expect(samples[0]?.at).toBe(Date.parse("2026-12-10T14:06:44Z"));
	});

	test("the 9.2 MP size is never parsed into a comparable sample", () => {
		const json = {
			...webkitSweep("2026-12-10T14:04:11Z", [2, 3]),
			window: { backing: [3600, 2560] },
		};
		expect(parseWebkitSweep(json)).toEqual([]);
	});
});

describe("sweep medians and verdicts", () => {
	const rowsFor = (p50s: number[]) =>
		summarize(
			p50s.map((p50, index) => ({
				stack: "webkit",
				size: "1800x1200" as const,
				variant: "batched",
				at: METAL_FIX_AT + index,
				p50,
				p95: p50 + 1,
				frames: 300,
				over16: 0,
				over33: 0,
				drawCalls: 7,
			})),
		);

	test("odd count uses the middle, spread is max minus min", () => {
		const [row] = rowsFor([2, 4, 3]);
		expect(row?.medianP50).toBe(3);
		expect(row?.spreadP50).toBe(2);
		expect(row?.sweeps).toBe(3);
	});

	test("even count averages the two middles", () => {
		const [row] = rowsFor([2, 4]);
		expect(row?.medianP50).toBe(3);
		expect(row?.sweeps).toBe(2);
	});

	test("overlapping spreads produce no winner, separated bands name one", () => {
		const sample = (stack: string, p50: number, spread: number) => ({
			stack,
			size: "1800x1200" as const,
			variant: "batched",
			sweeps: 2,
			frames: 600,
			medianP50: p50,
			spreadP50: spread,
			medianP95: p50,
			spreadP95: spread,
			over16: 0,
			over33: 0,
			drawCalls: 7,
			firstAt: METAL_FIX_AT,
		});
		expect(verdictLines([sample("webkit", 2, 1), sample("metal", 2.5, 0.1)])[0]).toContain(
			"spreads overlap",
		);
		expect(verdictLines([sample("webkit", 3, 0), sample("metal", 1, 0)])[0]).toContain(
			"metal faster",
		);
		expect(verdictLines([sample("webkit", 3, 0)])[0]).toContain(
			"no post-fix median from metal",
		);
	});
});

describe("provenance gate", () => {
	test("before the bloom fix is stale, after it is not, unrecorded is unprovable", () => {
		expect(staleReason(Date.parse("2026-12-10T13:39:29Z"), "the WebKit cost run")).toContain(
			"before the bloom fixes",
		);
		expect(staleReason(Date.parse("2026-12-10T14:04:11Z"), "a sweep")).toBeNull();
		expect(staleReason(null, "a sweep")).toContain("no run time");
	});
});
