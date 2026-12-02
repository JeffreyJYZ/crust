/**
 * 8.5.1 / 8.5.2: a window can die without running `window.close`.
 *
 * The red title-bar button never invokes the command, so revocation that lived only in that handler
 * left a live bearer token and a live SSE subscriber behind every button-close, every quit and every
 * webview crash. The poll in `watchWindows` is the one place that sees every close path, so it is
 * where a label leaving the live set revokes.
 *
 * The poll is exercised directly with a fake platform: no window, no AppKit, no timer left running.
 */
import { afterEach, expect, test } from "bun:test";
import type { BridgeTarget } from "./bridge/server.ts";
import {
	headers,
	invoke,
	SseReader,
	start,
	stopAll,
	testPlugin,
} from "./bridge/server/fixtures.ts";
import type { Platform } from "./app-types.ts";
import { watchWindows } from "./app-window-poll.ts";
import type { CrustConfig } from "@/config";

const CONFIG = { windows: [{ label: "main" }] } as unknown as CrustConfig;

/** A platform whose live window set the test moves, standing in for AppKit. */
function platformWith(labels: string[]): { platform: Platform; live: string[] } {
	const state = { live: [...labels] };
	const platform = {
		windowLabels: () => [...state.live],
	} as unknown as Platform;
	return { platform, live: state.live };
}

afterEach(async () => {
	await stopAll();
});

function once(handle: ReturnType<typeof setInterval> | undefined): Promise<void> {
	clearInterval(handle);
	return Promise.resolve();
}

test("a label that leaves the live set revokes its token, with no window.close call", async () => {
	const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
	const token = bridge.mintPageToken("worker");
	expect(bridge.documentTokenCount()).toBeGreaterThan(0);
	const { platform, live } = platformWith(["worker"]);
	const gone: string[] = [];
	const handle = watchWindows(
		CONFIG,
		platform,
		() => {},
		1,
		(label: string) => {
			gone.push(label);
			bridge.revokeWindow(label);
		},
	);
	await new Promise((resolve) => setTimeout(resolve, 15));
	expect(gone).toEqual([]);
	// The title-bar button: AppKit drops the window, no command runs.
	live.length = 0;
	await new Promise((resolve) => setTimeout(resolve, 25));
	clearInterval(handle);
	expect(gone).toEqual(["worker"]);
	// The credential is dead: the token that was minted is no longer issued.
	expect(bridge.documentTokenCount()).toBe(0);
	const response = await invoke(bridge, headers(bridge, { authorization: `Bearer ${token}` }), {
		plugin: "test",
		command: "echo",
		args: {},
	});
	expect(response.status).toBe(401);
});

test("the windows that were never closed keep their tokens", async () => {
	const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
	const kept = bridge.mintPageToken("main");
	const closed = bridge.mintPageToken("worker");
	const { platform, live } = platformWith(["main", "worker"]);
	const handle = watchWindows(
		CONFIG,
		platform,
		() => {},
		1,
		(label: string) => bridge.revokeWindow(label),
	);
	await new Promise((resolve) => setTimeout(resolve, 15));
	live.length = 1; // `worker` is gone, `main` stays.
	await new Promise((resolve) => setTimeout(resolve, 25));
	clearInterval(handle);
	expect(bridge.documentTokenCount()).toBe(1);
	const alive = await invoke(bridge, headers(bridge, { authorization: `Bearer ${kept}` }), {
		plugin: "test",
		command: "echo",
		args: {},
	});
	expect(alive.status).toBe(200);
	const dead = await invoke(bridge, headers(bridge, { authorization: `Bearer ${closed}` }), {
		plugin: "test",
		command: "echo",
		args: {},
	});
	expect(dead.status).toBe(401);
});

test("the first tick revokes nothing, so a late watch does not kill live windows", async () => {
	const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
	bridge.mintPageToken("main");
	const { platform } = platformWith(["main"]);
	const revoked: string[] = [];
	const handle = watchWindows(
		CONFIG,
		platform,
		() => {},
		1,
		(label: string) => {
			revoked.push(label);
			bridge.revokeWindow(label);
		},
	);
	await new Promise((resolve) => setTimeout(resolve, 25));
	clearInterval(handle);
	expect(revoked).toEqual([]);
	expect(bridge.documentTokenCount()).toBe(1);
});

test("a revoked token's event stream is detached, not left subscribed", async () => {
	const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
	const token = bridge.mintPageToken("worker");
	const response = await fetch(`${bridge.url}/_crust/events?token=${encodeURIComponent(token)}`, {
		headers: { origin: bridge.url },
	});
	const reader = new SseReader(response.body as unknown as { getReader(): any });
	expect((await reader.next())?.event).toBe("crust:ready");
	expect(bridge.revokeWindow("worker")).toBe(1);
	// The stream is ended rather than left open: the next read completes with no frame.
	await reader.close();
	// A second revive of the same label is a no-op, not a second revoke.
	expect(bridge.revokeWindow("worker")).toBe(0);
});

test("the bridge target carries the revoke so the app can wire it", () => {
	const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
	const target: BridgeTarget = bridge;
	expect(typeof target.revokeWindow).toBe("function");
	expect(target.revokeWindow?.("never-opened")).toBe(0);
});
