/**
 * `sleepAllow` racing an in-flight `sleepPrevent`: a release acknowledged while the native assertion
 * is still being acquired used to be overwritten when the acquisition resolved, leaving the
 * assertion held and every later prevent deduping against the stale id. A deferred adapter makes the
 * interleaving deterministic, with no timers. Split from `power-sleep.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { createPowerPlugin } from "@/plugins/power.ts";
import type { PowerAdapter, SleepAssertion } from "@/plugins/power-types.ts";

/** A promise the test resolves by hand, so the acquisition cannot complete early. */
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

describe("sleepAllow racing an in-flight sleepPrevent", () => {
	test("a release waits for the pending acquisition and leaves nothing held", async () => {
		const gate = deferred<SleepAssertion>();
		let nativeHeld = 0;
		let preventCalls = 0;
		const adapter: PowerAdapter = {
			state: () => ({ onAc: true, batteryPercent: 87, lowPowerMode: false }),
			idleSeconds: () => 12.5,
			preventSleep: () => {
				preventCalls += 1;
				return gate.promise;
			},
			allowSleep: () => {
				const released = nativeHeld > 0;
				nativeHeld = 0;
				return {
					ok: true,
					released,
					reason: released ? "assertion released" : "no assertion",
				};
			},
		};
		const plugin = createPowerPlugin(adapter);

		const preventing = plugin.commands.sleepPrevent({ reason: "long export" });
		const allowing = plugin.commands.sleepAllow();
		// The original acquisition completes successfully after the release was requested.
		nativeHeld = 1;
		gate.resolve({ ok: true, id: 1, reason: "assertion held" });

		expect(await allowing).toEqual({ ok: true, released: true });
		expect(await preventing).toEqual({ ok: true, id: 1 });
		expect(nativeHeld).toBe(0);

		// No stale held id: a fresh prevent calls the native adapter again.
		const before = preventCalls;
		await plugin.commands.sleepPrevent({ reason: "second" });
		expect(preventCalls).toBe(before + 1);
	});

	test("a rejecting acquisition still yields a typed release with no unhandled rejection", async () => {
		let rejections = 0;
		const onRejection = () => {
			rejections += 1;
		};
		process.on("unhandledRejection", onRejection);
		try {
			const gate = deferred<SleepAssertion>();
			let nativeHeld = 0;
			const adapter: PowerAdapter = {
				state: () => ({ onAc: true, batteryPercent: 87, lowPowerMode: false }),
				idleSeconds: () => 12.5,
				preventSleep: () => gate.promise,
				allowSleep: () => {
					const released = nativeHeld > 0;
					nativeHeld = 0;
					return {
						ok: true,
						released,
						reason: released ? "assertion released" : "no assertion",
					};
				},
			};
			const plugin = createPowerPlugin(adapter);
			const preventing = plugin.commands.sleepPrevent({ reason: "doomed" });
			const allowing = plugin.commands.sleepAllow();
			gate.reject(new Error("IOKit refused the assertion"));

			expect(await allowing).toEqual({ ok: true, released: false });
			const prevented = await preventing.then(
				() => "resolved",
				(error: unknown) => (error as Error).message,
			);
			expect(prevented).toBe("IOKit refused the assertion");
			expect(nativeHeld).toBe(0);
			await Promise.resolve();
			expect(rejections).toBe(0);
		} finally {
			process.off("unhandledRejection", onRejection);
		}
	});
});
