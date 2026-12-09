/** The shared quiet/ceiling signal: idle settles, EOF settles, and a continuous writer still stops. */

import { describe, expect, test } from "bun:test";

import { createLineRing, createQuiet, drain, keepReading } from "./shell-stream";

describe("the quiet bound", () => {
	test("arriving chunks restart the window; no chunk before the window elapses does not settle", async () => {
		const windowMs = 60;
		const gapMs = 20;
		// A loaded runner can stretch a 20 ms sleep past the 60 ms window, and a settle before that
		// stretched chunk is delivered is the window elapsing, not an early settle. Measure every gap
		// on the same clock the bound uses, before the `progress()` call, and retry a stretched run on
		// a fresh bound within a deadline. Only a run whose every chunk arrived inside the window
		// counts as proof, and a settle during such a run still fails below, so the assertion keeps
		// its strength. The 1 ms slack covers the read landing just before the call.
		const deadline = Date.now() + 2000;
		let proved = false;
		while (!proved && Date.now() < deadline) {
			const quiet = createQuiet(windowMs);
			let settled = false;
			const started = performance.now();
			// The window only counts once the direct child is gone; before that a silent pipe is live.
			quiet.exited();
			const waiting = quiet.wait().then(() => {
				settled = true;
			});
			let last = started;
			let late = false;
			for (let i = 0; i < 5; i++) {
				await Bun.sleep(gapMs);
				const now = performance.now();
				const gap = now - last;
				last = now;
				quiet.progress();
				if (gap >= windowMs - 1) {
					late = true;
					break;
				}
				expect(settled).toBe(false);
			}
			if (late || last - started <= windowMs + 1) continue;
			proved = true;
			const settleDeadline = Date.now() + 2000;
			while (!settled && Date.now() < settleDeadline) await Bun.sleep(10);
			expect(settled).toBe(true);
			await waiting;
		}
		expect(proved).toBe(true);
	});

	test("EOF releases a waiter immediately, without waiting for the window", async () => {
		const quiet = createQuiet(5000);
		const started = Date.now();
		const waiting = quiet.wait();
		quiet.done();
		await waiting;
		expect(Date.now() - started).toBeLessThan(500);
	});

	test("a continuous writer hits the ceiling, keeps collected lines and cancels the reader", async () => {
		const quiet = createQuiet(20, 80);
		let controller!: ReadableStreamDefaultController<Uint8Array<ArrayBufferLike>>;
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(c) {
				controller = c;
			},
			cancel() {
				cancelled = true;
			},
		});
		const ring = createLineRing();
		void drain(stream, ring, undefined, quiet);
		const waiting = quiet.wait();
		quiet.exited();
		const started = Date.now();
		const bytes = new TextEncoder().encode("line\n");
		while (Date.now() - started < 300) {
			try {
				controller.enqueue(bytes);
			} catch {
				// Cancelled at the ceiling: that is the behaviour under test.
				break;
			}
			quiet.progress();
			await Bun.sleep(5);
		}
		await waiting;
		expect(ring.lines().length).toBeGreaterThan(0);
		expect(cancelled).toBe(true);
		expect(Date.now() - started).toBeLessThan(1000);
	});

	test("a window settle ends the wait, not the stream, when the drain keeps reading", async () => {
		const quiet = createQuiet(20);
		let controller!: ReadableStreamDefaultController<Uint8Array<ArrayBufferLike>>;
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(c) {
				controller = c;
			},
			cancel() {
				cancelled = true;
			},
		});
		const ring = createLineRing();
		const encoder = new TextEncoder();
		void drain(stream, ring, undefined, keepReading(quiet));
		quiet.exited();
		// A row written after the window settled is still the caller's output: a stalled consumer
		// is not a silent writer, so only a ceiling may cancel the reader.
		await quiet.wait();
		controller.enqueue(encoder.encode("late\n"));
		await Bun.sleep(20);
		expect(ring.lines()).toEqual(["late"]);
		expect(cancelled).toBe(false);
		controller.close();
	});

	test("a line flushed at the settle is finished, not split, when its rest arrives", async () => {
		const quiet = createQuiet(20);
		let controller!: ReadableStreamDefaultController<Uint8Array<ArrayBufferLike>>;
		const stream = new ReadableStream<Uint8Array>({
			start(c) {
				controller = c;
			},
		});
		const ring = createLineRing();
		const encoder = new TextEncoder();
		void drain(stream, ring, undefined, keepReading(quiet));
		quiet.exited();
		controller.enqueue(encoder.encode("row-"));
		await quiet.wait();
		expect(ring.lines()).toEqual(["row-"]);
		controller.enqueue(encoder.encode("4\n"));
		await Bun.sleep(20);
		expect(ring.lines()).toEqual(["row-4"]);
		controller.close();
	});
});
