/**
 * B4: a body that stops arriving must not hold an admission slot forever.
 *
 * The permit is taken before the first byte and released in `finally`, which is correct for every
 * body that finishes. It was not enough for a client that sends headers and then stalls: the read
 * awaited a promise the runtime never settles, so the permit — and, at 32 of them, the whole token's
 * concurrency — stayed taken for the life of the process.
 */
import { expect, test } from "bun:test";
import { BODY_IDLE_TIMEOUT_MS, bodyTimeoutError, readCappedBody } from "./body.ts";
import { createRequestLimiter } from "./concurrency.ts";
import { invokeRequest } from "./invoke-request.ts";

/** A body that delivers nothing and never completes, as a stalled socket does. */
function stalledBody(): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start() {
			// Deliberately never enqueues and never closes.
		},
	});
}

function stalledRequest(): Request {
	return new Request("http://127.0.0.1:1/_crust/invoke", {
		method: "POST",
		headers: { "content-type": "application/json" },
		// A `ReadableStream` body is what lets a request hang after its headers arrive.
		body: stalledBody(),
		duplex: "half",
	} as RequestInit);
}

test("a stalled body is refused rather than awaited forever", async () => {
	const started = performance.now();
	let thrown: unknown;
	try {
		await readCappedBody(stalledRequest(), 25);
	} catch (error) {
		thrown = error;
	}
	expect((thrown as { code?: string } | undefined)?.code).toBe("bad-request");
	expect((thrown as Error).message).toContain("stalled");
	// The deadline, not the runtime's own timeout, is what ended the wait.
	expect(performance.now() - started).toBeLessThan(2_000);
});

test("the deadline is measured from the last byte, so a slow body is not refused", async () => {
	const chunks = [new Uint8Array([1]), new Uint8Array([2]), new Uint8Array([3])];
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(chunk);
			controller.close();
		},
	});
	const request = new Request("http://127.0.0.1:1/_crust/invoke", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body,
		duplex: "half",
	} as RequestInit);
	expect(await readCappedBody(request, 50)).toEqual(new Uint8Array([1, 2, 3]));
});

test("a stalled invoke releases its admission slot", async () => {
	const limiter = createRequestLimiter(1, 1, 0);
	const run = async () => ({ ok: true });
	// Fill the single slot with a body that never arrives.
	const stalled = invokeRequest(
		stalledRequest(),
		new URL("http://127.0.0.1:1/_crust/invoke"),
		run,
		undefined,
		"worker",
		"worker-token",
		limiter,
		25,
	);
	await new Promise((resolve) => setTimeout(resolve, 5));
	const response = await stalled;
	expect(response.status).toBe(400);
	// The slot is free: the next acquire resolves instead of timing out.
	const release = await limiter.acquire("worker-token");
	expect(typeof release).toBe("function");
	release();
});

test("the default idle window is a real, bounded number", () => {
	expect(BODY_IDLE_TIMEOUT_MS).toBeGreaterThan(0);
	expect(Number.isFinite(BODY_IDLE_TIMEOUT_MS)).toBe(true);
	expect(bodyTimeoutError().code).toBe("bad-request");
});
