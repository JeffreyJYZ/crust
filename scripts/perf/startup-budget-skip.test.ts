import { describe, expect, test } from "bun:test";
import { paintSkipReason, SKIPPED_EXIT, skipLine } from "./startup-budget-gate.ts";
import { REFUSED_EXIT } from "./startup-budget-summary.ts";

describe("the paint skip", () => {
	test("names no-paint for every driver refusal that means nothing painted", () => {
		expect(paintSkipReason(new Error("app run 0 never reached first paint"))).toBe("no-paint");
		expect(
			paintSkipReason(new Error("app run 0 refused: zero frames drawn (framesDrawn=0)")),
		).toBe("no-paint");
		expect(
			paintSkipReason(
				new Error(
					"app run 1 exited 1: no first-frame report in 20000 ms: zero frames drawn",
				),
			),
		).toBe("no-paint");
		expect(paintSkipReason("platform: no report within 30000 ms: zero frames drawn")).toBe(
			"no-paint",
		);
		// A driver timeout surfaces as a stack, phrase first and frames after.
		expect(
			paintSkipReason(
				new Error(
					"no first-frame report in 20000 ms: zero frames drawn\n    at main.ts:66",
				),
			),
		).toBe("no-paint");
		expect(
			paintSkipReason(
				new Error(
					"occlusion disable refused: no webview accepted (zero frames would follow)",
				),
			),
		).toBe("no-paint");
	});

	test("names no-active-space ahead of the page-level paint words", () => {
		// The probe refusal (`probe-space.ts`): the window was created off every
		// display's current Space and the page never painted, so the reason is the
		// desktop state, not the page.
		const refusal =
			"startup probe: window not on active space after creation (isOnActiveSpace=0): " +
			"the page cannot paint in this desktop state, so this run is unmeasurable, not slow";
		expect(paintSkipReason(new Error(refusal))).toBe("no-active-space");
		expect(
			paintSkipReason(new Error(`app run 0 exited 1: ${refusal}; zero frames drawn`)),
		).toBe("no-active-space");
		const line = skipLine(new Error(refusal));
		expect(line).toContain("SKIPPED no-active-space");
		expect(line).toContain("not on active space");
	});

	test("names on-screen ahead of no-active-space: appeared is not cannot-paint", () => {
		const guard =
			"startup probe: probe window on-screen guard refused: " +
			"CGWindowListCopyWindowInfo optionOnScreenOnly lists the woken window, " +
			"so the wake put a window over the owner's work";
		expect(paintSkipReason(new Error(guard))).toBe("on-screen");
		expect(
			paintSkipReason(new Error(`${guard}; window not on active space after creation`)),
		).toBe("on-screen");
		const line = skipLine(new Error(guard));
		expect(line).toContain("SKIPPED on-screen");
		expect(line).toContain("on-screen guard refused");
	});

	test("leaves real failures alone", () => {
		expect(paintSkipReason(new Error("app run 0 exited 1: dyld: library not loaded"))).toBe(
			undefined,
		);
		expect(paintSkipReason(new Error("crust build exited 1: no backend entry"))).toBe(
			undefined,
		);
	});

	test("its exit code is distinct from pass, over-ceiling and refused", () => {
		expect(SKIPPED_EXIT).not.toBe(0);
		expect(SKIPPED_EXIT).not.toBe(1);
		expect(SKIPPED_EXIT).not.toBe(REFUSED_EXIT);
	});

	test("the skip line is one line and names the reason", () => {
		const line = skipLine(new Error("app\nrun 0 never reached first paint"));
		expect(line).toContain("SKIPPED no-paint");
		expect(line).not.toContain("\n");
		expect(skipLine(new Error("boom"))).toBeUndefined();
	});
});
