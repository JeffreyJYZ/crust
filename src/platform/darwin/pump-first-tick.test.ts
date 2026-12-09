/**
 * The deferred first pump tick. `start` normally runs the first drain synchronously, before any
 * window exists; with `deferFirstTick` that drain parks until `releaseFirstTick` (the platform
 * calls it once the first window's load is issued) or the fallback fires, so the AppKit lazy
 * loading inside the first tick overlaps the web process start instead of preceding the window.
 * Timers are stubbed, as in `pump-cadence.test.ts`, so a loaded host cannot flake the ordering.
 */
import { describe, expect, test } from "bun:test";
import { createPump, FIRST_PUMP_TICK_FALLBACK_MS } from "./pump.ts";

interface PendingTimer {
	fn: () => void;
	cleared: boolean;
	fired: boolean;
}

function stubTimers() {
	const realSet = globalThis.setTimeout;
	const realClear = globalThis.clearTimeout;
	const delays: number[] = [];
	const queue: PendingTimer[] = [];
	globalThis.setTimeout = ((fn: () => void, ms: number) => {
		delays.push(ms);
		const pending: PendingTimer = { fn, cleared: false, fired: false };
		queue.push(pending);
		return pending as unknown as ReturnType<typeof setTimeout>;
	}) as typeof setTimeout;
	globalThis.clearTimeout = ((timer: PendingTimer) => {
		timer.cleared = true;
	}) as unknown as typeof clearTimeout;
	const runNext = (): boolean => {
		const pending = queue.find((entry) => !entry.cleared && !entry.fired);
		if (pending === undefined) return false;
		pending.fired = true;
		pending.fn();
		return true;
	};
	const restore = (): void => {
		globalThis.setTimeout = realSet;
		globalThis.clearTimeout = realClear;
	};
	return { delays, runNext, restore };
}

describe("the deferred first pump tick", () => {
	test("parks the first tick until release, then re-arms at the normal cadence", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ deferFirstTick: true });
			let calls = 0;
			pump.start(16, () => {
				calls++;
				return 0;
			});
			// Nothing ran inside `start`; only the fallback is pending.
			expect(calls).toBe(0);
			expect(pump.pumping).toBe(true);
			expect(timers.delays).toEqual([FIRST_PUMP_TICK_FALLBACK_MS]);

			pump.releaseFirstTick();
			// Release schedules the tick at 0, it does not run it inline.
			expect(calls).toBe(0);
			expect(timers.delays).toEqual([FIRST_PUMP_TICK_FALLBACK_MS, 0]);

			expect(timers.runNext()).toBe(true);
			expect(calls).toBe(1);
			expect(timers.delays).toEqual([FIRST_PUMP_TICK_FALLBACK_MS, 0, 16]);

			// A second release (a later window) must not schedule a second chain.
			pump.releaseFirstTick();
			expect(timers.delays).toEqual([FIRST_PUMP_TICK_FALLBACK_MS, 0, 16]);
			expect(timers.runNext()).toBe(true);
			expect(calls).toBe(2);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("the fallback releases a launch that never creates a window", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ deferFirstTick: true });
			let calls = 0;
			pump.start(16, () => {
				calls++;
				return 0;
			});
			expect(timers.runNext()).toBe(true);
			expect(timers.delays).toEqual([FIRST_PUMP_TICK_FALLBACK_MS, 0]);
			expect(timers.runNext()).toBe(true);
			expect(calls).toBe(1);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("stop before release leaves no tick and no timer", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ deferFirstTick: true });
			let calls = 0;
			pump.start(16, () => {
				calls++;
				return 0;
			});
			pump.stop();
			expect(pump.pumping).toBe(false);
			expect(timers.runNext()).toBe(false);
			pump.releaseFirstTick();
			expect(timers.runNext()).toBe(false);
			expect(calls).toBe(0);
		} finally {
			timers.restore();
		}
	});

	test("without the deferral the first tick still runs inside start", () => {
		const timers = stubTimers();
		try {
			const pump = createPump();
			let calls = 0;
			pump.start(16, () => {
				calls++;
				return 0;
			});
			expect(calls).toBe(1);
			expect(timers.delays).toEqual([16]);
			pump.stop();
		} finally {
			timers.restore();
		}
	});
});
