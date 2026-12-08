/**
 * The hitch arithmetic: which frames were slow, whether they repeat, and whether the host stalled
 * with them. The point of every test here is that a report cannot round a periodic block into an
 * average that hides it, and cannot call two spikes a period.
 */
import { describe, expect, test } from "bun:test";
import {
	correlate,
	createTickRecorder,
	findStalls,
	HITCH_MS,
	periodOf,
} from "./scroll-frames-hitch.ts";

/** A frame series at 60 fps, with a chosen gap inserted at a chosen frame index. */
function series(frames: number, hitches: Record<number, number>, base = 16.7): number[] {
	return Array.from({ length: frames }, (_, index) => hitches[index] ?? base);
}

describe("scroll frames: stall detection", () => {
	test("a steady series has no stalls", () => {
		expect(findStalls(series(300, {}))).toEqual([]);
	});

	test("a single slow frame is one stall with its own onset", () => {
		const stalls = findStalls(series(120, { 60: 90 }));
		expect(stalls).toHaveLength(1);
		// 60 frames of 16.7 ms precede it, so the onset is that much elapsed time.
		expect(stalls[0]?.atMs).toBeCloseTo(60 * 16.7, 0);
		expect(stalls[0]?.maxGapMs).toBe(90);
		expect(stalls[0]?.frames).toBe(1);
	});

	test("adjacent slow frames are one stall, not one stall each", () => {
		const stalls = findStalls(series(120, { 60: 40, 61: 50, 62: 60 }));
		expect(stalls).toHaveLength(1);
		expect(stalls[0]?.frames).toBe(3);
		expect(stalls[0]?.maxGapMs).toBe(60);
	});

	test("a normal frame between two slow ones splits them", () => {
		const stalls = findStalls(series(120, { 60: 40, 62: 40 }));
		expect(stalls).toHaveLength(2);
	});

	test("the threshold is exclusive, so a dropped slot at 25 ms is not a stall", () => {
		expect(findStalls(series(120, { 30: HITCH_MS }))).toEqual([]);
		expect(findStalls(series(120, { 30: HITCH_MS + 0.1 }))).toHaveLength(1);
	});
});

describe("scroll frames: period", () => {
	const at = (times: number[]) => times.map((atMs) => ({ atMs, frames: 1, maxGapMs: 40 }));

	test("two stalls are not a period, however even the interval", () => {
		expect(periodOf(at([1000, 3000]))).toBeUndefined();
	});

	test("evenly spaced stalls are periodic at their median", () => {
		const period = periodOf(at([500, 2500, 4500, 6500]));
		expect(period?.periodic).toBe(true);
		expect(period?.medianMs).toBe(2000);
		expect(period?.minMs).toBe(2000);
	});

	test("jitter inside the tolerance is still periodic", () => {
		const period = periodOf(at([500, 2500, 4460, 6500]));
		expect(period?.periodic).toBe(true);
		expect(period?.maxMs).toBe(2040);
	});

	test("one wild interval is not periodic, which is what load looks like", () => {
		const period = periodOf(at([500, 2500, 9000, 11000]));
		expect(period?.periodic).toBe(false);
		expect(period?.minMs).toBe(2000);
		expect(period?.maxMs).toBe(6500);
	});
});

describe("scroll frames: host tick recorder", () => {
	test("gaps are the delta between consecutive callbacks", () => {
		let now = 1000;
		const recorder = createTickRecorder(8, () => now);
		recorder.record();
		now += 16;
		recorder.record();
		now += 200;
		recorder.record();
		const gaps = recorder.gaps();
		expect(gaps.map((gap) => gap.gapMs)).toEqual([16, 200]);
		expect(gaps[1]?.atMs).toBe(216);
	});

	test("a wrapped buffer keeps the newest entries and reports what it dropped", () => {
		let now = 0;
		const recorder = createTickRecorder(3, () => now);
		for (let index = 0; index < 6; index += 1) {
			recorder.record();
			now += 10 + index;
		}
		expect(recorder.gaps()).toHaveLength(3);
		expect(recorder.dropped()).toBe(2);
	});
});

describe("scroll frames: which process blocked", () => {
	const stalls = [
		{ atMs: 1000, frames: 1, maxGapMs: 40 },
		{ atMs: 5000, frames: 1, maxGapMs: 40 },
	];

	test("a stall with a host tick over the threshold is matched", () => {
		const answer = correlate(stalls, [{ atMs: 1000, gapMs: 45 }], 0, 30);
		expect(answer.matched).toBe(1);
		expect(answer.unmatched.map((stall) => stall.atMs)).toEqual([5000]);
	});

	test("no host tick over the threshold means the web process blocked alone", () => {
		const answer = correlate(stalls, [{ atMs: 1000, gapMs: 16 }], 0, 30);
		expect(answer.matched).toBe(0);
		expect(answer.hostOver).toEqual([]);
	});

	test("the alignment offset moves the window, so a known skew still matches", () => {
		const answer = correlate(stalls, [{ atMs: 1500, gapMs: 45 }], 500, 30);
		expect(answer.matched).toBe(1);
	});
});
