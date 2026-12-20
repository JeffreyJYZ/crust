/**
 * The serve-mode pin. Bun 1.5 defaults `Bun.serve` to production, and the bridge always ran
 * development mode before, so `startBridge` pins the mode through `StartBridgeOptions`:
 * development by default, production only when a caller says so. Both modes must answer invokes
 * identically, and a thrown handler error stays the typed JSON error envelope in either mode,
 * never Bun's rendered error page.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./fixtures.ts";

afterEach(stopAll);

/** The auth header every invoke needs: the bridge's own bearer token. */
function auth(bridge: ReturnType<typeof start>) {
	return headers(bridge, { authorization: `Bearer ${bridge.token}` });
}

async function expectEcho(bridge: ReturnType<typeof start>): Promise<void> {
	const response = await invoke(bridge, auth(bridge), {
		plugin: "test",
		command: "echo",
		args: { hello: "world" },
	});
	expect(response.status).toBe(200);
	expect((await readJson(response)).result).toEqual({ hello: "world" });
}

describe("the bridge's serve mode", () => {
	test("defaults to development mode, the pre-1.5 behaviour", async () => {
		const bridge = start({ handlers: [testPlugin] });
		expect(bridge.server.development).toBe(true);
		await expectEcho(bridge);
	});

	test("a caller can pin the production mode", async () => {
		const bridge = start({ handlers: [testPlugin], development: false });
		expect(bridge.server.development).toBe(false);
		await expectEcho(bridge);
	});

	test("a thrown handler error is the typed JSON envelope in both modes", async () => {
		for (const development of [true, false]) {
			const bridge = start({ handlers: [testPlugin], development });
			const response = await invoke(bridge, auth(bridge), {
				plugin: "test",
				command: "boom",
				args: {},
			});
			expect(response.status).toBe(500);
			expect(await readJson(response)).toMatchObject({
				ok: false,
				error: { code: "handler-error" },
			});
		}
	});
});
