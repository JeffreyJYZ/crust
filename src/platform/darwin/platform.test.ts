import { describe, expect, test } from "bun:test";
import { resetActivationPolicy } from "@/plugins/activation-policy.ts";
import { DarwinPlatform, windowLiveness } from "./index.ts";
import { FIRST_PUMP_TICK_FALLBACK_MS } from "./pump.ts";

describe("window liveness", () => {
	/**
	 * The defect this rule exists for: `-windowNumber` never reads 0 after a close.
	 * Measured 2026-11-13 on macOS 27, `-close` ordered the window out (`isVisible` 1 → 0
	 * in 1.02 ms, still 0 after 300 ms and after 1 s of pumping) while the device number
	 * stayed 517, and 518 for a second window that got `-orderOut:` before `-close`.
	 */
	test("a closed window is gone even though AppKit keeps its device number", () => {
		expect(
			windowLiveness({
				visible: false,
				miniaturized: false,
				appHidden: false,
				inAppWindows: true,
			}),
		).toBe(false);
	});

	test("a minimised window and a hidden app are both still open", () => {
		expect(
			windowLiveness({
				visible: false,
				miniaturized: true,
				appHidden: false,
				inAppWindows: true,
			}),
		).toBe(true);
		expect(
			windowLiveness({
				visible: false,
				miniaturized: false,
				appHidden: true,
				inAppWindows: true,
			}),
		).toBe(true);
	});

	test("an ordinary on-screen window is open", () => {
		expect(
			windowLiveness({
				visible: true,
				miniaturized: false,
				appHidden: false,
				inAppWindows: true,
			}),
		).toBe(true);
	});

	/**
	 * The regression this gate now carries: a closed window has isVisible=0 and
	 * isMiniaturized=0. Cmd+H sets appHidden=1, so the old OR resurrected it as
	 * open, it stayed in list(), isOpen() returned true and create() refused the
	 * label as a duplicate. -close removes the window from -[NSApplication windows],
	 * so inAppWindows=0 is the authoritative "gone" fact and must win.
	 */
	test("a closed window stays closed when the app is hidden", () => {
		expect(
			windowLiveness({
				visible: false,
				miniaturized: false,
				appHidden: true,
				inAppWindows: false,
			}),
		).toBe(false);
	});
});

/**
 * Read what a shipped app would get: the runner itself is a test run, so both flags the guard reads
 * are cleared. `NODE_ENV` alone was not enough once the suite set `CRUST_TEST=1` for every test
 * process, which is exactly what `isTestRun()` tests first.
 */
function outsideTestRun<T>(read: () => T): T {
	const savedNode = process.env.NODE_ENV;
	const savedCrust = process.env.CRUST_TEST;
	delete process.env.NODE_ENV;
	delete process.env.CRUST_TEST;
	try {
		return read();
	} finally {
		if (savedNode !== undefined) process.env.NODE_ENV = savedNode;
		else delete process.env.NODE_ENV;
		if (savedCrust !== undefined) process.env.CRUST_TEST = savedCrust;
		else delete process.env.CRUST_TEST;
	}
}

describe("app.activate policy", () => {
	test("defaults to first when the config omits the key, so a second window stays put", () => {
		expect(outsideTestRun(() => new DarwinPlatform().activateMode)).toBe("first");
	});

	test("carries the configured mode, and an unknown one never reaches here", () => {
		expect(outsideTestRun(() => new DarwinPlatform({ activate: "always" }).activateMode)).toBe(
			"always",
		);
		expect(outsideTestRun(() => new DarwinPlatform({ activate: "first" }).activateMode)).toBe(
			"first",
		);
		expect(outsideTestRun(() => new DarwinPlatform({ activate: "never" }).activateMode)).toBe(
			"never",
		);
	});

	test("inside a test run every mode is never", () => {
		resetActivationPolicy();
		for (const activate of ["always", "first", "never"] as const) {
			expect(new DarwinPlatform({ activate }).activateMode).toBe("never");
		}
	});
});

describe("pump timer", () => {
	test("starts, ticks, and stops without leaving a timer", async () => {
		const platform = new DarwinPlatform();
		platform.pump(16);
		expect(platform.pumping).toBe(true);
		expect(platform.ticks).toBeGreaterThan(0);

		await Bun.sleep(60);
		expect(platform.ticks).toBeGreaterThan(1);

		platform.stopPump();
		expect(platform.pumping).toBe(false);
		const stoppedAt = platform.ticks;

		// If the chain re-armed itself the counter would keep climbing.
		await Bun.sleep(60);
		expect(platform.ticks).toBe(stoppedAt);
	});

	test("refuses a non-positive interval", () => {
		const platform = new DarwinPlatform();
		expect(() => platform.pump(0)).toThrow();
		expect(() => platform.pump(-1)).toThrow();
	});

	test("CRUST_DEFER_FIRST_PUMP_TICK parks the first tick until the fallback", async () => {
		const saved = process.env.CRUST_DEFER_FIRST_PUMP_TICK;
		process.env.CRUST_DEFER_FIRST_PUMP_TICK = "1";
		try {
			const platform = new DarwinPlatform();
			platform.pump(16);
			expect(platform.pumping).toBe(true);
			expect(platform.ticks).toBe(0);

			await Bun.sleep(FIRST_PUMP_TICK_FALLBACK_MS + 200);
			expect(platform.ticks).toBeGreaterThan(0);

			platform.stopPump();
			expect(platform.pumping).toBe(false);
		} finally {
			if (saved === undefined) delete process.env.CRUST_DEFER_FIRST_PUMP_TICK;
			else process.env.CRUST_DEFER_FIRST_PUMP_TICK = saved;
		}
	});

	test("CRUST_DEFER_FIRST_PUMP_TICK set after construction is read at pump()", async () => {
		const saved = process.env.CRUST_DEFER_FIRST_PUMP_TICK;
		const platform = new DarwinPlatform();
		process.env.CRUST_DEFER_FIRST_PUMP_TICK = "1";
		try {
			platform.pump(16);
			expect(platform.pumping).toBe(true);
			expect(platform.ticks).toBe(0);
			await Bun.sleep(FIRST_PUMP_TICK_FALLBACK_MS + 200);
			expect(platform.ticks).toBeGreaterThan(0);
			platform.stopPump();
			expect(platform.pumping).toBe(false);
		} finally {
			if (saved === undefined) delete process.env.CRUST_DEFER_FIRST_PUMP_TICK;
			else process.env.CRUST_DEFER_FIRST_PUMP_TICK = saved;
		}
	});
});
