/**
 * The pure half of the scroll probe: percentile arithmetic, the page-result parser, and the refusal
 * paths. A probe that prints a friendly number from zero frames, or from a page that never scrolled,
 * has measured nothing, so every one of those cases must refuse by name.
 */
import { describe, expect, test } from "bun:test";
import { judge, MIN_FPS, readMeasurement, summarise, type ScrollEvidence } from "./scroll-frames.ts";
import { instrumented } from "./scroll-frames-page.ts";

/** A healthy evidence row: 3 s at 60 fps, the page scrolling throughout. */
function healthy(overrides: Partial<ScrollEvidence> = {}): ScrollEvidence {
	const deltas = Array.from({ length: 180 }, () => 16.7);
	return {
		deltas,
		movedFrames: 179,
		range: 512,
		first: 0,
		last: 512,
		height: 2400,
		viewport: 640,
		visibility: "visible",
		ms: 3000,
		...overrides,
	};
}

describe("scroll frames: percentile summary", () => {
	test("p50, p95 and max sit at their nearest-rank positions", () => {
		// 1..100 already ascending, so every rank is exact and hand-checkable.
		const deltas = Array.from({ length: 100 }, (_, index) => index + 1);
		const summary = summarise(deltas);
		expect(summary.frames).toBe(100);
		expect(summary.p50).toBe(50);
		expect(summary.p95).toBe(95);
		expect(summary.max).toBe(100);
	});

	test("unsorted input is sorted, and the caller's array is not mutated", () => {
		const deltas = [40, 10, 30, 20];
		const copy = [...deltas];
		const summary = summarise(deltas);
		expect(deltas).toEqual(copy);
		expect(summary.max).toBe(40);
		expect(summary.p50).toBe(20);
	});

	test("a single frame repeats at every percentile instead of dividing by zero", () => {
		expect(summarise([16.7])).toEqual({ frames: 1, p50: 16.7, p95: 16.7, max: 16.7 });
	});

	test("fractional intervals round to one decimal place", () => {
		// Sub-ms: Math.round puts 33.34 and 33.36 on either side of a close neighbour.
		const summary = summarise([33.34, 33.36, 33.35]);
		expect(summary.p50).toBe(33.4);
		expect(summary.max).toBe(33.4);
	});

	test("zero frames throws rather than inventing a number", () => {
		expect(() => summarise([])).toThrow("no frames were measured");
	});
});

describe("scroll frames: the verdict refuses a run that proved nothing", () => {
	test("a healthy run is measured", () => {
		const verdict = judge(healthy());
		expect(verdict.ok).toBe(true);
		if (verdict.ok) expect(verdict.summary.frames).toBe(180);
	});

	test("zero frames refuses by name", () => {
		const verdict = judge(healthy({ deltas: [] }));
		expect(verdict.ok).toBe(false);
		if (!verdict.ok) expect(verdict.refused).toContain("no animation frames");
	});

	test("an unmoved scrollTop refuses even when the frame count is healthy", () => {
		const verdict = judge(healthy({ range: 0, first: 120, last: 120, movedFrames: 0 }));
		expect(verdict.ok).toBe(false);
		if (!verdict.ok) expect(verdict.refused).toContain("scrollTop never moved");
	});

	test("a page with no scroll extent refuses before the frame count", () => {
		const verdict = judge(healthy({ height: 640, viewport: 640 }));
		expect(verdict.ok).toBe(false);
		if (!verdict.ok) expect(verdict.refused).toContain("no scroll extent");
	});

	test("too few frames for the duration refuses at the fps floor", () => {
		const deltas = Array.from({ length: MIN_FPS - 1 }, () => 100);
		const verdict = judge(healthy({ deltas, ms: 1000 }));
		expect(verdict.ok).toBe(false);
		if (!verdict.ok) expect(verdict.refused).toContain(`${MIN_FPS} fps`);
	});

	test("a non-positive measure window refuses", () => {
		for (const ms of [0, -1, Number.NaN]) {
			const verdict = judge(healthy({ ms }));
			expect(verdict.ok).toBe(false);
			if (!verdict.ok) expect(verdict.refused).toContain("is not positive");
		}
	});
});

describe("scroll frames: reading what the page posted", () => {
	test("a complete measurement parses", () => {
		const raw = JSON.stringify({
			deltas: [16.7, 16.8],
			movedFrames: 2,
			range: 16,
			first: 0,
			last: 16,
			height: 2400,
			viewport: 640,
			visibility: "visible",
		});
		const parsed = readMeasurement(raw);
		expect(parsed?.deltas).toEqual([16.7, 16.8]);
		expect(parsed?.movedFrames).toBe(2);
	});

	test("an empty answer, bad JSON and a wrong shape are all undefined", () => {
		expect(readMeasurement("")).toBeUndefined();
		expect(readMeasurement("not json")).toBeUndefined();
		expect(readMeasurement("null")).toBeUndefined();
		expect(readMeasurement(JSON.stringify({ deltas: [1], movedFrames: 1 }))).toBeUndefined();
		expect(readMeasurement(JSON.stringify({ deltas: ["a"], movedFrames: 1 }))).toBeUndefined();
	});
});

describe("scroll frames: page instrumentation", () => {
	test("the hook and its ready signal are inserted before the body closes", () => {
		const page = instrumented("<html><body><p>x</p></body></html>");
		expect(page).toContain("window.__scroll");
		expect(page).toContain('fetch("/ready")');
		expect(page.indexOf("window.__scroll")).toBeLessThan(page.indexOf("</body>"));
	});

	test("a page with no body tag still gets the hook", () => {
		const page = instrumented("<p>bare</p>");
		expect(page.endsWith("</script>")).toBe(true);
		expect(page).toContain("window.__scroll");
	});
});
