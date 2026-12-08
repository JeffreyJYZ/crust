/**
 * The first-paint hook. The shim answers -1 while no window is painting, so the pump must keep
 * waiting through those ticks and report once on the first painting one: `App.run()` starts its
 * deferred mounts from it, and an early report would put them back in front of the frame.
 * Timing is driven through a stubbed timer so a loaded host cannot turn this into a slow failure.
 */
import { describe, expect, test } from "bun:test";
import { createPump } from "./pump.ts";

function withStubbedTimers(body: (next: () => void) => void): void {
	const realSet = globalThis.setTimeout;
	const realClear = globalThis.clearTimeout;
	let queued: (() => void) | undefined;
	globalThis.setTimeout = ((fn: () => void) => {
		queued = fn;
		return 1 as unknown as ReturnType<typeof setTimeout>;
	}) as typeof setTimeout;
	globalThis.clearTimeout = (() => undefined) as typeof clearTimeout;
	try {
		body(() => queued?.());
	} finally {
		globalThis.setTimeout = realSet;
		globalThis.clearTimeout = realClear;
	}
}

describe("the pump's first-paint hook", () => {
	test("waits through -1 ticks and reports once on the first painting tick", () => {
		withStubbedTimers((next) => {
			const pump = createPump();
			const fired: string[] = [];
			pump.onFirstPaint(() => fired.push("paint"));
			const statuses = [-1, -1, 3, 3];
			let index = 0;
			pump.start(4, () => statuses[index++] ?? 3, 60);
			// start() ticks once: -1 is the occluded backoff, not a frame.
			expect(fired).toEqual([]);
			next();
			expect(fired).toEqual([]);
			next();
			expect(fired).toEqual(["paint"]);
			next();
			expect(fired).toEqual(["paint"]);
			pump.stop();
		});
	});

	test("a listener registered after the frame was painted runs at once", () => {
		withStubbedTimers(() => {
			const pump = createPump();
			pump.start(4, () => 3, 60);
			const fired: string[] = [];
			pump.onFirstPaint(() => fired.push("paint"));
			expect(fired).toEqual(["paint"]);
			pump.stop();
		});
	});

	test("a -1 tick still re-arms at the occluded cadence while paint is pending", () => {
		const delays: number[] = [];
		const realSet = globalThis.setTimeout;
		const realClear = globalThis.clearTimeout;
		let queued: (() => void) | undefined;
		globalThis.setTimeout = ((fn: () => void, ms: number) => {
			delays.push(ms);
			queued = fn;
			return 1 as unknown as ReturnType<typeof setTimeout>;
		}) as typeof setTimeout;
		globalThis.clearTimeout = (() => undefined) as typeof clearTimeout;
		try {
			const pump = createPump();
			const fired: string[] = [];
			pump.onFirstPaint(() => fired.push("paint"));
			pump.start(4, () => -1, 60);
			expect(delays).toEqual([60]);
			queued?.();
			expect(fired).toEqual([]);
			pump.stop();
		} finally {
			globalThis.setTimeout = realSet;
			globalThis.clearTimeout = realClear;
		}
	});
});
