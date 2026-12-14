/**
 * The reachable path for `browser.update`: the bridge derives the action `browser:update` from the
 * command name, so a capability set that names it lets a page through and one that omits it refuses.
 * A command that only its own unit test can reach is the defect this file exists to catch.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { SecurityConfig } from "../config/types.ts";
import { createBrowserPlugin } from "@/plugins/browser";
import { ALLOWED, BOUNDS, FakeBrowser } from "@/plugins/browser-fake";
import { headers, invoke, readJson, start, stopAll } from "./server/fixtures.ts";

afterEach(stopAll);

const CAPABILITIES: NonNullable<SecurityConfig["capabilities"]> = [
	{ name: "browser", actions: ["browser:open", "browser:update"] },
];

function secured() {
	return {
		handlers: [createBrowserPlugin({ origins: [ALLOWED] }, new FakeBrowser())],
		security: { capabilities: CAPABILITIES, grants: { main: ["browser"] } },
	};
}

async function call(bridge: ReturnType<typeof start>, body: Record<string, unknown>) {
	return await invoke(bridge, headers(bridge, { authorization: `Bearer ${bridge.token}` }), body);
}

describe("browser:update is a bridge action", () => {
	test("a page holding browser:update reaches the command", async () => {
		const bridge = start(secured());
		const opened = await call(bridge, {
			plugin: "browser",
			command: "open",
			args: { label: "docs", url: `${ALLOWED}/`, bounds: BOUNDS },
		});
		expect(opened.status).toBe(200);
		const updated = await call(bridge, {
			plugin: "browser",
			command: "update",
			args: { label: "docs", visible: false },
		});
		expect(updated.status).toBe(200);
		expect((await readJson(updated)).result).toEqual({ ok: true });
	});

	test("a capability set without browser:update refuses it by name", async () => {
		const bridge = start({
			handlers: [createBrowserPlugin({ origins: [ALLOWED] }, new FakeBrowser())],
			security: {
				capabilities: [{ name: "browser", actions: ["browser:open"] }],
				grants: { main: ["browser"] },
			},
		});
		await call(bridge, {
			plugin: "browser",
			command: "open",
			args: { label: "docs", url: `${ALLOWED}/`, bounds: BOUNDS },
		});
		const denied = await call(bridge, {
			plugin: "browser",
			command: "update",
			args: { label: "docs", visible: false },
		});
		expect(denied.status).toBe(403);
		expect((await readJson(denied)).error.message).toContain("browser:update");
	});
});
