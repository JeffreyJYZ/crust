/**
 * The edge between config and a real launch: `DarwinPlatform.createWindow` must actually ask for a
 * placement, and must do it after the window is tracked so a refusal still has a label the error
 * path can close.
 *
 * The placement logic itself has its own suite (`space-window.test.ts`) and the validation its own
 * (`validate-testing.test.ts`), both on fakes. What neither covers is the one line in
 * `platform.ts` that calls it, which is the line that makes `testing.space` more than a library
 * function. This reads the source of that call rather than launching a window, because a launch
 * belongs to the probe e2e and this must stay runnable with no display at all.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = readFileSync(join(import.meta.dir, "platform.ts"), "utf8");

describe("createWindow asks for the Space placement", () => {
	test("calls placeProbeWindow with the native window it just tracked", () => {
		const create = SOURCE.slice(SOURCE.indexOf("createWindow(options: WindowOptions)"));
		const body = create.slice(0, create.indexOf("\n\t}"));
		const tracked = body.indexOf("this.#windows.track(handle, pointers)");
		const placed = body.indexOf("placeProbeWindow(pointers.win)");
		expect(tracked).toBeGreaterThanOrEqual(0);
		expect(placed).toBeGreaterThanOrEqual(0);
		// Tracked first: a throw from placement must leave a label the close path knows.
		expect(placed).toBeGreaterThan(tracked);
	});

	test("the placement is the only call, and nothing switches a display's Space", () => {
		expect(SOURCE.split("placeProbeWindow(").length - 1).toBe(1);
		expect(SOURCE).not.toContain("SetCurrentSpace");
	});
});
