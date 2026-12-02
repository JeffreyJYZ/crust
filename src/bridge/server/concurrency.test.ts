/**
 * Finding 32: an ungranted command still gets a body buffered and parsed today. Admission must
 * happen before that buffer, but an ordinary burst must not see an unsolicited rate-limit error.
 * The ceilings are derived from the 2 MiB body measurement recorded in concurrency.ts.
 */
import { afterEach, expect, test } from "bun:test";
import { definePlugin } from "../../plugins/define.ts";
import {
	ACQUIRE_WAIT_MS,
	createRequestLimiter,
	MAX_IN_FLIGHT_PER_TOKEN,
	MAX_IN_FLIGHT_TOTAL,
} from "./concurrency.ts";
import { headers, invoke, start, stopAll, testPlugin } from "./fixtures.ts";

let started = 0;
const releases: Array<() => void> = [];
const hold = definePlugin({
	name: "hold",
	commands: {
		wait: async () => {
			started += 1;
			await new Promise<void>((resolve) => releases.push(resolve));
			return { ok: true };
		},
	},
});

function held(bridge: ReturnType<typeof start>, token: string): Promise<Response> {
	return fetch(`${bridge.url}/_crust/invoke`, {
		method: "POST",
		headers: headers(bridge, { authorization: `Bearer ${token}` }),
		body: JSON.stringify({ plugin: "hold", command: "wait" }),
	});
}

async function waitForStarted(count: number): Promise<void> {
	for (let i = 0; i < 400 && started < count; i += 1) await Bun.sleep(5);
	if (started < count) throw new Error(`only ${started} requests reached the handler`);
}

afterEach(async () => {
	while (releases.length > 0) releases.pop()?.();
	started = 0;
	await stopAll();
});

test("eight concurrent ordinary invokes all succeed", async () => {
	const bridge = start({ handlers: [testPlugin, hold], indexHtml: "<html></html>" });
	const responses = await Promise.all(
		Array.from({ length: 8 }, (_unused, index) =>
			invoke(bridge, headers(bridge, { authorization: `Bearer ${bridge.token}` }), {
				plugin: "test",
				command: "echo",
				args: { index },
			}),
		),
	);
	expect(responses.map((response) => response.status)).toEqual(Array(8).fill(200));
});

test("a twenty-thumbnail burst from one window is not throttled", async () => {
	const bridge = start({ handlers: [testPlugin, hold], indexHtml: "<html></html>" });
	const worker = bridge.mintPageToken("worker");
	const responses = await Promise.all(
		Array.from({ length: 20 }, (_unused, index) =>
			invoke(bridge, headers(bridge, { authorization: `Bearer ${worker}` }), {
				plugin: "test",
				command: "echo",
				args: { index },
			}),
		),
	);
	expect(responses.map((response) => response.status)).toEqual(Array(20).fill(200));
});

test("an over-ceiling token waits a bounded time, then gets a named 429", async () => {
	const bridge = start({ handlers: [testPlugin, hold], indexHtml: "<html></html>" });
	const pending: Promise<Response>[] = [];
	for (let i = 0; i < MAX_IN_FLIGHT_PER_TOKEN; i += 1) pending.push(held(bridge, bridge.token));
	await waitForStarted(MAX_IN_FLIGHT_PER_TOKEN);
	const began = performance.now();
	const refused = await held(bridge, bridge.token);
	const waited = performance.now() - began;
	expect(refused.status).toBe(429);
	// Not an instant refusal, not an unbounded wait: the queue is given a real chance to clear.
	expect(waited).toBeGreaterThanOrEqual(ACQUIRE_WAIT_MS / 2);
	expect(waited).toBeLessThan(1000);
	const body = (await refused.json()) as { error: { code: string; message: string } };
	expect(body.error.code).toBe("too-many-requests");
	expect(body.error.message).toContain(`per-token limit ${MAX_IN_FLIGHT_PER_TOKEN}`);
	expect(body.error.message).toContain(`bridge-wide limit ${MAX_IN_FLIGHT_TOTAL}`);
	expect(started).toBe(MAX_IN_FLIGHT_PER_TOKEN);
	while (releases.length > 0) releases.pop()?.();
	for (const response of await Promise.all(pending)) expect(response.status).toBe(200);
});

test("the global cap is independent and a queued request gets a freed slot", async () => {
	// Small custom ceilings keep this unit-level proof short while exercising the same code path.
	const limiter = createRequestLimiter(4, 6, 30);
	const releases: Array<() => void> = [];
	for (let i = 0; i < 4; i += 1) releases.push(await limiter.acquire("a"));
	for (let i = 0; i < 2; i += 1) releases.push(await limiter.acquire("b"));
	const began = performance.now();
	let refused: Error | undefined;
	try {
		await limiter.acquire("c");
	} catch (error) {
		refused = error as Error;
	}
	const waited = performance.now() - began;
	expect(refused).toBeInstanceOf(Error);
	expect((refused as { code?: string }).code).toBe("too-many-requests");
	expect(waited).toBeGreaterThanOrEqual(15);
	expect(waited).toBeLessThan(300);
	// The token is below its own ceiling: the 429 came from the bridge-wide counter alone.
	const releaseC = limiter.acquire("c");
	releases.shift()?.();
	const granted = await releaseC;
	expect(typeof granted).toBe("function");
	granted();
	for (const release of releases) release();
});
