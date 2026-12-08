/**
 * Bridge-level proofs for late handler registration over the real HTTP route: an invoke that
 * arrives before its plugin finished building waits (bounded), succeeds once the handler lands,
 * and every existing gate stays in front of the wait.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./server/fixtures.ts";

afterEach(stopAll);

const authorized = (bridge: Parameters<typeof headers>[0]) =>
	headers(bridge, { authorization: `Bearer ${bridge.token}` });

describe("late handler registration", () => {
	test("an invoke before registration waits and then succeeds", async () => {
		const bridge = start({ handlers: [testPlugin], handlerWaitMs: 500 });
		const pending = invoke(bridge, authorized(bridge), { plugin: "late", command: "ping" });
		await Bun.sleep(25);
		bridge.handlers.register("late.ping", () => "pong");
		const response = await pending;
		expect(response.status).toBe(200);
		expect((await readJson(response)).result).toBe("pong");
	});

	test("an invoke whose registration never comes gets the bounded refusal", async () => {
		const bridge = start({ handlers: [testPlugin], handlerWaitMs: 40 });
		const started = performance.now();
		const response = await invoke(bridge, authorized(bridge), {
			plugin: "late",
			command: "never",
		});
		const elapsed = performance.now() - started;
		expect(response.status).toBe(404);
		expect((await readJson(response)).error.code).toBe("unknown-command");
		expect(elapsed).toBeGreaterThanOrEqual(30);
	});

	test("a late registration cannot hijack a command already registered", async () => {
		const bridge = start({ handlers: [testPlugin], handlerWaitMs: 500 });
		expect(() => bridge.handlers.register("test.echo", () => "hijacked")).toThrow(
			'duplicate handler "test.echo"',
		);
		const response = await invoke(bridge, authorized(bridge), {
			plugin: "test",
			command: "echo",
			args: { n: 1 },
		});
		expect((await readJson(response)).result).toEqual({ n: 1 });
	});

	test("the token gate answers before any wait", async () => {
		const bridge = start({ handlers: [testPlugin], handlerWaitMs: 5000 });
		const response = await invoke(bridge, headers(bridge), {
			plugin: "late",
			command: "ping",
		});
		expect(response.status).toBe(401);
		expect((await readJson(response)).error.code).toBe("unauthorized");
	});
});
