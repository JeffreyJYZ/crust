/**
 * The paint verdict, proven against fake launcher results so no desktop state
 * is involved: a live-and-painted launch passes, a suspended zero-frame
 * launch skips by name, and a crash fails. The real binary in
 * `paint.test.ts` feeds this same decision its launch result and sample.
 */
import { describe, expect, test } from "bun:test";

import {
	decidePaintResult,
	PAINT_TEST_ENV,
	paintTestOptedIn,
	type PaintLaunch,
} from "./paint-decision.ts";

/** A fake launcher: the result a launch would have returned, sample included. */
const fakeLaunch = (launch: PaintLaunch): PaintLaunch => launch;

describe("paint decision", () => {
	test("live-and-painted passes", () => {
		const verdict = decidePaintResult(
			fakeLaunch({
				code: 0,
				stdout: "",
				stderr: "",
				sample: {
					painted: true,
					framesDrawn: 3,
					marks: { occlusionDisabled: 90, firstRafAt: 120 },
				},
			}),
		);
		expect(verdict).toEqual({ kind: "pass", firstRafAt: 120 });
	});

	test("suspended window skips by name: no first-frame report, no sample", () => {
		// The shipped fixture entry's timeout shape: it exits 1 having drawn
		// nothing and written no sample. Zero frames here is the suspended
		// window, not a broken app.
		const verdict = decidePaintResult(
			fakeLaunch({
				code: 1,
				stdout: "",
				stderr: "Error: no first-frame report in 20000 ms: zero frames drawn, rAF never ran",
				sample: undefined,
			}),
		);
		expect(verdict.kind).toBe("skip");
		if (verdict.kind !== "skip") throw new Error("expected a skip");
		expect(verdict.reason).toContain("SKIPPED");
		expect(verdict.reason).toContain("suspended window");
	});

	test("suspended window skips by name: occlusion acquire ran, still zero frames", () => {
		// The probe's occlusion acquire ran (its mark is in the sample) and the
		// page still drew zero frames, so the window stayed suspended despite
		// the probe. Same decision for the shipped arm's sample shape.
		for (const code of [0, 1]) {
			const verdict = decidePaintResult(
				fakeLaunch({
					code,
					stdout: "",
					stderr: "",
					sample: {
						painted: false,
						framesDrawn: 0,
						marks: { occlusionDisabled: 90 },
					},
				}),
			);
			expect({ code, kind: verdict.kind }).toEqual({ code, kind: "skip" });
			if (verdict.kind !== "skip") throw new Error("expected a skip");
			expect(verdict.reason).toContain("SKIPPED");
			expect(verdict.reason).toContain("occlusionDisabled");
		}
	});

	test("window off the active space skips by that name: the probe fast refusal, no sample", () => {
		// The shipped fixture entry's off-Space refusal (`probe-occlusion.ts`): it
		// exits inside the short grace, having drawn nothing and written no sample.
		// The desktop state is the reason, so this skips by that name, never fails.
		const verdict = decidePaintResult(
			fakeLaunch({
				code: 1,
				stdout: "",
				stderr:
					"Error: startup probe: window not on active space after creation " +
					"(isOnActiveSpace=0): the page cannot paint in this desktop state, " +
					"so this run is unmeasurable, not slow",
				sample: undefined,
			}),
		);
		expect(verdict.kind).toBe("skip");
		if (verdict.kind !== "skip") throw new Error("expected a skip");
		expect(verdict.reason).toContain("SKIPPED");
		expect(verdict.reason).toContain("not on active space");
	});

	test("wake appeared on screen skips by the guard name, no sample", () => {
		// The shipped fixture entry's on-screen guard refusal (`probe-space.ts`):
		// the wake listed the window on a display, so the run stopped before any
		// paint question. Environmental, never a product failure.
		const verdict = decidePaintResult(
			fakeLaunch({
				code: 1,
				stdout: "",
				stderr:
					"Error: startup probe: probe window on-screen guard refused: " +
					"CGWindowListCopyWindowInfo optionOnScreenOnly lists the woken window, " +
					"so the wake put a window over the owner's work",
				sample: undefined,
			}),
		);
		expect(verdict.kind).toBe("skip");
		if (verdict.kind !== "skip") throw new Error("expected a skip");
		expect(verdict.reason).toContain("SKIPPED");
		expect(verdict.reason).toContain("on-screen guard refused");
	});

	test("crash fails, and never becomes a skip", () => {
		const verdict = decidePaintResult(
			fakeLaunch({
				code: 137,
				stdout: "",
				stderr: "bun: segmentation fault, core dumped",
				sample: undefined,
			}),
		);
		expect(verdict.kind).toBe("fail");
		if (verdict.kind !== "fail") throw new Error("expected a failure");
		expect(verdict.reason).toContain("FAIL");
		expect(verdict.reason).toContain("exited 137");
		expect(verdict.reason).not.toContain("SKIPPED");
	});

	test("painted:false while the frame pipeline was live fails", () => {
		const verdict = decidePaintResult(
			fakeLaunch({
				code: 0,
				stdout: "",
				stderr: "",
				sample: {
					painted: false,
					framesDrawn: 2,
					marks: { occlusionDisabled: 90, firstRafAt: 100 },
				},
			}),
		);
		expect(verdict.kind).toBe("fail");
		if (verdict.kind !== "fail") throw new Error("expected a failure");
		expect(verdict.reason).toContain("painted:false");
		expect(verdict.reason).toContain("live");
	});

	test("the proof is opt-in, exactly 1", () => {
		expect(PAINT_TEST_ENV).toBe("CRUST_PAINT_TEST");
		expect(paintTestOptedIn({})).toBe(false);
		expect(paintTestOptedIn({ CRUST_PAINT_TEST: "1" })).toBe(true);
		expect(paintTestOptedIn({ CRUST_PAINT_TEST: "true" })).toBe(false);
		expect(paintTestOptedIn({ CRUST_PAINT_TEST: "0" })).toBe(false);
		// The existing favourable-desktop opt-in CI already sets counts too.
		expect(paintTestOptedIn({ CRUST_SWEEP_ACTIVATE: "1" })).toBe(true);
		expect(paintTestOptedIn({ CRUST_SWEEP_ACTIVATE: "0" })).toBe(false);
	});
});
