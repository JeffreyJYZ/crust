/**
 * The -1 backoff is paint-only. A window ordered front but never activated reads as
 * occluded (its visible bit is set, its composited bit clear), so that state must not
 * stop the event dequeue: the Dock's responsiveness ping arrives through this path.
 * A real never-activated window is needed to observe the ping itself, so these are
 * source assertions on the order of the dequeue, the dispatch and the backoff.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const source = readFileSync(join(import.meta.dir, "shim/50_app.c"), "utf8");
const pump = source.split("int shim_pump(")[1] ?? "";

const DEQUEUE = 'sel_registerName("nextEventMatchingMask:untilDate:inMode:dequeue:")';
const SEND = 'sel_registerName("sendEvent:")';
const BACKOFF = "result = -1;";

describe("the -1 pump backoff", () => {
	test("dequeues and dispatches events before it can report -1", () => {
		expect(pump).toContain(DEQUEUE);
		expect(pump).toContain(SEND);
		expect(pump).toContain(BACKOFF);
		expect(pump.indexOf(DEQUEUE)).toBeLessThan(pump.indexOf(BACKOFF));
		expect(pump.indexOf(SEND)).toBeLessThan(pump.indexOf(BACKOFF));
	});

	test("limits the backoff to the returned status, not the dequeue path", () => {
		expect(pump).toContain("int painting = shim_any_window_painting(app);");
		expect(pump).toContain("if (!painting) result = -1;");
		const created = pump.indexOf("shim_pool_new()");
		const drained = pump.lastIndexOf("shim_pool_drain(pool)");
		expect(pump.slice(created, drained)).not.toMatch(/\breturn\b/);
	});

	test("keeps the non-blocking dequeue on every cadence", () => {
		expect(pump).toContain(
			'sel_registerName("nextEventMatchingMask:untilDate:inMode:dequeue:"), ~0UL, 0, mode, 1',
		);
	});
});
