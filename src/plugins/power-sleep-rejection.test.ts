/**
 * A rejecting native adapter must not turn a handled command failure into a process fatal: an ignored
 * `.finally()` rejection used to emit `unhandledRejection` even when the caller caught the command.
 * Split from `power-sleep.test.ts` for the line cap.
 */

import { describe, expect, test } from "bun:test";
import { createPowerPlugin } from "@/plugins/power.ts";
import type { PowerAdapter } from "@/plugins/power-types.ts";

describe("sleepPrevent with a rejecting adapter", () => {
	test("a caught command rejection emits no unhandledRejection", async () => {
		let rejections = 0;
		const onRejection = () => {
			rejections += 1;
		};
		process.on("unhandledRejection", onRejection);
		try {
			const adapter: PowerAdapter = {
				state: () => ({
					onAc: true,
					batteryPercent: 50,
					lowPowerMode: false,
				}),
				idleSeconds: () => 1,
				preventSleep: () => Promise.reject(new Error("IOKit refused the assertion")),
				allowSleep: () => ({
					ok: true,
					released: false,
					reason: "no assertion is held",
				}),
			};
			const command = createPowerPlugin(adapter).commands.sleepPrevent({
				reason: "a long export",
			});
			const caught = await command.then(
				() => "resolved",
				(error: unknown) => (error as Error).message,
			);
			expect(caught).toBe("IOKit refused the assertion");
			await Bun.sleep(20);
			expect(rejections).toBe(0);
		} finally {
			process.off("unhandledRejection", onRejection);
		}
	});
});
