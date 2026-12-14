/** The pump's timing behaviour, split from `platform.test.ts` when that file passed the 200-line
 *  cap. A 5 ms pump is timing-sensitive by nature, so every wait here is a bounded poll rather
 *  than a fixed sleep: a loaded CI host delivered exactly two iterations in 40 ms and a fixed
 *  sleep reported the runner's load as a pump regression. */
import { describe, expect, test } from "bun:test";

import { fakeBackend } from "./fake-backend.ts";
import { LinuxPlatform } from "./index.ts";

/** Poll to a bounded deadline. A pump that never fires still fails, because the deadline expires. */
async function until(predicate: () => boolean, deadlineMs = 2000): Promise<void> {
	const deadline = Date.now() + deadlineMs;
	while (!predicate() && Date.now() < deadline) await Bun.sleep(5);
}

describe("pump", () => {
	test("counts only native iterations the backend says it ran", async () => {
		let attempts = 0;
		const { backend } = fakeBackend({
			iterate() {
				// The JS timer keeps firing, but GTK never actually iterates.
				attempts++;
				return attempts > 2;
			},
		});
		const platform = new LinuxPlatform(backend);
		platform.pump(5);
		expect(platform.ticks).toBe(0);
		await until(() => attempts > 3);
		platform.stopPump();
		expect(attempts).toBeGreaterThan(2);
		expect(platform.ticks).toBe(attempts - 2);
	});

	test("iterates the backend on the interval it was given", async () => {
		const { backend, calls } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		platform.pump(5);
		expect(platform.pumping).toBe(true);
		expect(platform.ticks).toBe(1);

		await until(() => platform.ticks > 2);
		expect(platform.ticks).toBeGreaterThan(2);
		expect(calls.iterate).toBe(platform.ticks);

		platform.stopPump();
		expect(platform.pumping).toBe(false);
		const stoppedAt = platform.ticks;
		await Bun.sleep(30);
		expect(platform.ticks).toBe(stoppedAt);
	});

	test("refuses a non-positive interval", () => {
		const { backend } = fakeBackend();
		const platform = new LinuxPlatform(backend);
		expect(() => platform.pump(0)).toThrow();
		expect(() => platform.pump(-1)).toThrow();
		expect(() => platform.pump(Number.NaN)).toThrow();
	});
});
