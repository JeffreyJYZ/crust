/**
 * Finding 16: a document token dies with its window. Eviction at the 256-mint cap stays the
 * backstop, not the only revocation path.
 */
import { afterEach, expect, test } from "bun:test";
import { fakeAdapter } from "../../plugins/window-fake.ts";
import { createWindowPlugin } from "../../plugins/window.ts";
import { type BridgeHandle } from "../server.ts";
import { headers, invoke, start, stopAll, testPlugin } from "./fixtures.ts";

function bridgeWith(labels: string[]): {
	bridge: BridgeHandle;
	adapter: ReturnType<typeof fakeAdapter>;
} {
	const adapter = fakeAdapter(labels);
	return {
		adapter,
		bridge: start({
			handlers: [testPlugin, createWindowPlugin(adapter)],
			indexHtml: "<html></html>",
		}),
	};
}

const close = (bridge: BridgeHandle, token: string, label: string) =>
	invoke(bridge, headers(bridge, { authorization: `Bearer ${token}` }), {
		plugin: "window",
		command: "close",
		args: { label },
	});

const echo = (bridge: BridgeHandle, token: string) =>
	invoke(bridge, headers(bridge, { authorization: `Bearer ${token}` }), {
		plugin: "test",
		command: "echo",
		args: 1,
	});

afterEach(async () => {
	await stopAll();
});

test("closing a window revokes its document token", async () => {
	const { bridge } = bridgeWith(["main", "worker"]);
	const worker = bridge.mintPageToken("worker");
	expect((await echo(bridge, worker)).status).toBe(200);
	expect((await close(bridge, worker, "worker")).status).toBe(200);
	expect((await echo(bridge, worker)).status).toBe(401);
	// The process seed is not a document token; revoking a window must not kill the bridge.
	expect((await echo(bridge, bridge.token)).status).toBe(200);
});

test("closing another window revokes that window's token, not the caller's", async () => {
	const { bridge } = bridgeWith(["main", "worker", "admin"]);
	const worker = bridge.mintPageToken("worker");
	const admin = bridge.mintPageToken("admin");
	expect((await close(bridge, worker, "admin")).status).toBe(200);
	expect((await echo(bridge, admin)).status).toBe(401);
	expect((await echo(bridge, worker)).status).toBe(200);
});
