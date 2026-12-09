/**
 * The occluded pump. The shim returns -1 when no window is painting; the JS chain must then back
 * off and, the moment a window reports visible again, return to the normal cadence. Timing is driven
 * through a stubbed timer so a loaded host cannot turn this into a fifteen-minute false failure.
 */
import { describe, expect, test } from "bun:test";
import { createPump, OCCLUDED_PUMP_INTERVAL_MS } from "./pump.ts";

function stubTimers() {
	const realSet = globalThis.setTimeout;
	const realClear = globalThis.clearTimeout;
	const delays: number[] = [];
	let queued: (() => void) | undefined;
	globalThis.setTimeout = ((fn: () => void, ms: number) => {
		delays.push(ms);
		queued = fn;
		return 1 as unknown as ReturnType<typeof setTimeout>;
	}) as typeof setTimeout;
	globalThis.clearTimeout = (() => undefined) as typeof clearTimeout;
	return {
		delays,
		runQueued: (): boolean => {
			if (queued === undefined) return false;
			const fn = queued;
			queued = undefined;
			fn();
			return true;
		},
		restore: (): void => {
			globalThis.setTimeout = realSet;
			globalThis.clearTimeout = realClear;
		},
	};
}

describe("the occluded pump cadence", () => {
	test("rejects a non-positive slow interval", () => {
		const pump = createPump();
		expect(() => pump.start(16, () => 0, 0)).toThrow(/slowMs/);
		pump.stop();
	});

	test("backs off on -1 and restores the normal cadence after a visible tick", () => {
		const realSet = globalThis.setTimeout;
		const realClear = globalThis.clearTimeout;
		const delays: number[] = [];
		let queued: (() => void) | undefined;
		globalThis.setTimeout = ((fn: () => void, ms: number) => {
			delays.push(ms);
			queued = fn;
			return 1 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;
		globalThis.clearTimeout = (() => undefined) as typeof clearTimeout;
		try {
			const pump = createPump();
			let calls = 0;
			pump.start(4, () => (++calls <= 2 ? -1 : 0), 60);
			// start() ticks once immediately, then re-arms at the status it just saw.
			expect(delays).toEqual([60]);
			queued?.();
			expect(delays).toEqual([60, 60]);
			queued?.();
			expect(delays).toEqual([60, 60, 4]);
			pump.stop();
		} finally {
			globalThis.setTimeout = realSet;
			globalThis.clearTimeout = realClear;
		}
		expect(OCCLUDED_PUMP_INTERVAL_MS).toBe(100);
	});

	test("a refused restart stops the previous chain instead of leaving it running", () => {
		const timers = stubTimers();
		try {
			const pump = createPump();
			let calls = 0;
			pump.start(16, () => {
				calls++;
				return 0;
			});
			expect(timers.delays).toEqual([16]);
			expect(() => pump.start(0, () => 0)).toThrow(/intervalMs/);
			expect(pump.pumping).toBe(false);
			// The stale queued step must not tick or re-arm under the refused start.
			expect(timers.runQueued()).toBe(true);
			expect(calls).toBe(1);
			expect(timers.delays).toEqual([16]);
		} finally {
			timers.restore();
		}
	});

	test("a tick that stops the pump does not re-arm a second chain", () => {
		const timers = stubTimers();
		try {
			const holder: { pump?: ReturnType<typeof createPump> } = {};
			holder.pump = createPump();
			holder.pump.start(16, () => {
				holder.pump?.stop();
				return 0;
			});
			expect(holder.pump.pumping).toBe(false);
			expect(timers.delays).toEqual([]);
			expect(timers.runQueued()).toBe(false);
		} finally {
			timers.restore();
		}
	});

	test("a tick that restarts the pump leaves exactly one chain", () => {
		const timers = stubTimers();
		try {
			const holder: { pump?: ReturnType<typeof createPump> } = {};
			holder.pump = createPump();
			let inner = 0;
			let restarted = false;
			holder.pump.start(16, () => {
				if (!restarted) {
					restarted = true;
					holder.pump?.start(8, () => {
						inner++;
						return 0;
					});
				}
				return 0;
			});
			expect(inner).toBe(1);
			expect(timers.delays).toEqual([8]);
			expect(timers.runQueued()).toBe(true);
			expect(inner).toBe(2);
			expect(timers.delays).toEqual([8, 8]);
			holder.pump.stop();
		} finally {
			timers.restore();
		}
	});
});
