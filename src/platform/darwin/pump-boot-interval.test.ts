/**
 * The boot-phase pump interval. Paint work happens only inside a tick (`updateWindows` in
 * `shim_pump`), so a steady 16 ms cadence quantizes first paint by up to one interval. With
 * `bootIntervalMs` the pump ticks fast for the first `BOOT_TICK_COUNT` ticks, then the steady
 * interval takes over; unset, every tick is the steady interval as before. Timers are stubbed,
 * as in `pump-cadence.test.ts`, so the tick count is driven deterministically.
 */
import { describe, expect, test } from "bun:test";
import { BOOT_PUMP_INTERVAL_MS, BOOT_TICK_COUNT, createPump } from "./pump.ts";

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

describe("the boot pump interval", () => {
	test("ticks fast for BOOT_TICK_COUNT ticks, then the steady interval", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ bootIntervalMs: BOOT_PUMP_INTERVAL_MS });
			let calls = 0;
			pump.start(16, () => {
				calls++;
				return 0;
			});
			expect(calls).toBe(1);
			expect(pump.bootExpiredBeforePaint).toBe(false);
			for (let i = 0; i < BOOT_TICK_COUNT; i++) expect(timers.runNext()).toBe(true);
			expect(pump.bootExpiredBeforePaint).toBe(true);
			expect(calls).toBe(1 + BOOT_TICK_COUNT);
			expect(timers.delays.slice(0, BOOT_TICK_COUNT)).toEqual(
				Array(BOOT_TICK_COUNT).fill(BOOT_PUMP_INTERVAL_MS),
			);
			expect(timers.delays[BOOT_TICK_COUNT]).toBe(16);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("steady state is unchanged when the boot interval is not set", () => {
		const timers = stubTimers();
		try {
			const pump = createPump();
			pump.start(16, () => 0);
			for (let i = 0; i < 3; i++) expect(timers.runNext()).toBe(true);
			expect(timers.delays).toEqual([16, 16, 16, 16]);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("the occluded backoff still wins during boot", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ bootIntervalMs: BOOT_PUMP_INTERVAL_MS });
			let calls = 0;
			pump.start(
				16,
				() => {
					calls++;
					return calls === 1 ? -1 : 0;
				},
				60,
			);
			expect(timers.delays).toEqual([60]);
			expect(timers.runNext()).toBe(true);
			expect(timers.delays).toEqual([60, BOOT_PUMP_INTERVAL_MS]);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("stop clears the boot stretch and leaves no timer; a restart reapplies it", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ bootIntervalMs: BOOT_PUMP_INTERVAL_MS });
			let calls = 0;
			const tick = (): number => {
				calls++;
				return 0;
			};
			pump.start(16, tick);
			expect(timers.delays).toEqual([BOOT_PUMP_INTERVAL_MS]);
			pump.stop();
			expect(pump.pumping).toBe(false);
			expect(timers.runNext()).toBe(false);
			pump.start(16, tick);
			expect(calls).toBe(2);
			expect(timers.delays.at(-1)).toBe(BOOT_PUMP_INTERVAL_MS);
			pump.stop();
			expect(timers.runNext()).toBe(false);
		} finally {
			timers.restore();
		}
	});

	test("occluded ticks do not consume the boot stretch", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ bootIntervalMs: BOOT_PUMP_INTERVAL_MS });
			let occluded = true;
			pump.start(16, () => (occluded ? -1 : 0), 60);
			for (let i = 0; i < BOOT_TICK_COUNT + 1; i++) expect(timers.runNext()).toBe(true);
			expect(pump.bootTicksLeft).toBe(BOOT_TICK_COUNT);
			expect(timers.delays.every((delay) => delay === 60)).toBe(true);
			occluded = false;
			expect(timers.runNext()).toBe(true);
			expect(timers.delays.at(-1)).toBe(BOOT_PUMP_INTERVAL_MS);
			expect(pump.bootTicksLeft).toBe(BOOT_TICK_COUNT - 1);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("a later release does not restore boot, but a restart does", () => {
		const timers = stubTimers();
		try {
			const pump = createPump({ bootIntervalMs: BOOT_PUMP_INTERVAL_MS });
			pump.start(16, () => 0);
			for (let i = 0; i < BOOT_TICK_COUNT; i++) expect(timers.runNext()).toBe(true);
			expect(pump.bootTicksLeft).toBe(0);
			expect(pump.bootExpiredBeforePaint).toBe(true);
			// A second window releases here and deliberately gets no fresh stretch.
			pump.releaseFirstTick();
			expect(timers.runNext()).toBe(true);
			expect(timers.delays.at(-1)).toBe(16);
			expect(pump.bootTicksLeft).toBe(0);
			pump.stop();
			pump.start(16, () => 0);
			expect(pump.bootTicksLeft).toBe(BOOT_TICK_COUNT - 1);
			expect(pump.bootExpiredBeforePaint).toBe(false);
			expect(timers.delays.at(-1)).toBe(BOOT_PUMP_INTERVAL_MS);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("a boot interval getter is re-read on each start", () => {
		const timers = stubTimers();
		try {
			let boot: number | undefined;
			const pump = createPump({ bootIntervalMs: () => boot });
			pump.start(16, () => 0);
			expect(timers.delays).toEqual([16]);
			pump.stop();
			boot = BOOT_PUMP_INTERVAL_MS;
			pump.start(16, () => 0);
			expect(timers.delays.at(-1)).toBe(BOOT_PUMP_INTERVAL_MS);
			pump.stop();
		} finally {
			timers.restore();
		}
	});

	test("refuses a non-positive boot interval", () => {
		for (const bootIntervalMs of [0, -1, Number.NaN]) {
			const pump = createPump({ bootIntervalMs });
			expect(() => pump.start(16, () => 0)).toThrow(/bootIntervalMs/);
		}
	});
});
