/**
 * Finding 15: a window command may target its caller by default, but a different label needs the
 * `window:manage` grant. The rule is applied in the bridge runner so every state/chrome/capture
 * command gets it without a second implementation in the plugins.
 */
import { afterEach, expect, test } from "bun:test";
import type { SecurityConfig } from "../../config/types.ts";
import { fakeAdapter } from "../../plugins/window-fake.ts";
import { createWindowPlugin } from "../../plugins/window.ts";
import { type BridgeHandle } from "../server.ts";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./fixtures.ts";

const SECURITY: SecurityConfig = {
	capabilities: [
		{ name: "close", actions: ["window:close", "window:setSize"] },
		{ name: "manage", actions: ["window:manage"] },
		{ name: "echo", actions: ["test:echo"] },
	],
	grants: {
		worker: ["close", "echo"],
		admin: ["close", "manage", "echo"],
	},
};

function bridgeWith(adapter: ReturnType<typeof fakeAdapter>): BridgeHandle {
	return start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
		security: SECURITY,
	});
}

const worker = (bridge: BridgeHandle) => bridge.mintPageToken("worker");
const admin = (bridge: BridgeHandle) => bridge.mintPageToken("admin");

async function command(
	bridge: BridgeHandle,
	token: string,
	name: string,
	args: unknown,
): Promise<Response> {
	return await invoke(bridge, headers(bridge, { authorization: `Bearer ${token}` }), {
		plugin: "window",
		command: name,
		args,
	});
}

afterEach(async () => {
	await stopAll();
});

test("a worker cannot close another window", async () => {
	const adapter = fakeAdapter(["worker", "admin"]);
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, worker(bridge), "close", { label: "admin" });
	expect(response.status).toBe(403);
	expect(adapter.calls).not.toContain("close:admin");
});

test("a worker can close itself", async () => {
	const adapter = fakeAdapter(["worker", "admin"]);
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, worker(bridge), "close", { label: "worker" });
	expect(response.status).toBe(200);
	expect(adapter.calls).toContain("close:worker");
});

test("a worker cannot resize another window, and the rule reaches the state group", async () => {
	const adapter = fakeAdapter(["worker", "admin"]);
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, worker(bridge), "setSize", {
		label: "admin",
		width: 10,
		height: 10,
	});
	expect(response.status).toBe(403);
	expect(adapter.calls).not.toContain("setSize:admin:10x10");
});

test("a holder of window:manage may target another window", async () => {
	const adapter = fakeAdapter(["worker", "admin"]);
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, admin(bridge), "close", { label: "worker" });
	expect(response.status).toBe(200);
	expect(adapter.calls).toContain("close:worker");
});

test("open capability tables keep the old cross-window behaviour", async () => {
	const adapter = fakeAdapter(["worker", "admin"]);
	const open = start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
	});
	const response = await command(open, open.mintPageToken("worker"), "close", { label: "admin" });
	expect(response.status).toBe(200);
	expect(adapter.calls).toContain("close:admin");
	expect((await readJson(response)).result).toMatchObject({ ok: true, label: "admin" });
});
