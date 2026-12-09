import { describe, expect, test } from "bun:test";
import {
	FIRST_FRAME_DEADLINE_MS,
	OFF_ACTIVE_SPACE_GRACE_MS,
	firstFrameTimeoutMessage,
	firstFrameWaitMs,
	offActiveSpaceRefusal,
	onScreenGuardRefusal,
	probeWindowSpace,
	probeWindowsOffActiveSpace,
	wakeOffActiveSpaceWindows,
} from "./probe-space.ts";

/**
 * The off-active-Space wait and refusal, proven without a window: the gate-off
 * shapes are the shipped-path protection, and the wait/message pair is the one
 * both arms throw from.
 */
describe("the probe off-active-Space wait", () => {
	test("the off-active-Space wait is the short grace, the on-Space wait the full deadline", () => {
		expect(FIRST_FRAME_DEADLINE_MS).toBe(20_000);
		expect(OFF_ACTIVE_SPACE_GRACE_MS).toBeLessThan(FIRST_FRAME_DEADLINE_MS);
		expect(firstFrameWaitMs(false)).toBe(FIRST_FRAME_DEADLINE_MS);
		expect(firstFrameWaitMs(true)).toBe(OFF_ACTIVE_SPACE_GRACE_MS);
		const onSpace = firstFrameTimeoutMessage(false);
		expect(onSpace).toContain("no first-frame report");
		expect(onSpace).toContain("zero frames drawn");
		const offSpace = firstFrameTimeoutMessage(true);
		expect(offSpace).toBe(offActiveSpaceRefusal());
		expect(offSpace).toContain("not on active space");
		expect(offSpace).toContain("unmeasurable, not slow");
		expect(offSpace).not.toContain("zero frames");
	});

	test("the on-screen guard passes only an unlisted read, and refuses by its own name", () => {
		expect(onScreenGuardRefusal(0)).toBeUndefined();
		const listed = onScreenGuardRefusal(1);
		expect(listed).toContain("on-screen guard refused");
		expect(listed).toContain("over the owner's work");
		expect(listed).not.toContain("not on active space");
		const unreadable = onScreenGuardRefusal(-1);
		expect(unreadable).toContain("on-screen guard refused");
		expect(unreadable).toContain("could not be read");
		expect(unreadable).not.toContain("not on active space");
	});

	test("the off-active-Space helpers stay inert without both probe flags", () => {
		expect(probeWindowSpace({})).toBe("unknown");
		expect(probeWindowsOffActiveSpace({})).toBe(false);
		expect(probeWindowsOffActiveSpace({ CRUST_TEST: "1" })).toBe(false);
		expect(wakeOffActiveSpaceWindows({})).toBe(false);
	});
});
