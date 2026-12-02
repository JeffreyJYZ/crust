/**
 * B1: the target policy used to read `plugin === "window"` only, so `navigation.*` — the one group
 * that reattaches the target window's document credential on a native load — never saw it. A page
 * in one window could point another window at a bridge path (which gets that window's token) and
 * then read the address back. Every plugin command that names a window is covered now.
 */
import { afterEach, expect, test } from "bun:test";
import type { SecurityConfig } from "../../config/types.ts";
import type { NavigationAdapter } from "../../plugins/navigation.ts";
import { createNavigationPlugin } from "../../plugins/navigation.ts";
import { fakeAdapter } from "../../plugins/window-fake.ts";
import { createWindowPlugin } from "../../plugins/window.ts";
import { type BridgeHandle } from "../server.ts";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./fixtures.ts";

const SECURITY: SecurityConfig = {
	capabilities: [
		{
			name: "navigate",
			actions: ["navigation:state", "navigation:reload", "navigation:loadUrl"],
		},
		{ name: "manage", actions: ["window:manage"] },
	],
	grants: {
		worker: ["navigate"],
		admin: ["navigate", "manage"],
	},
};

/** Two windows the resolver can answer for, and a record of which one each call reached. */
function navigationAdapter(): { adapter: NavigationAdapter; seen: string[] } {
	const seen: string[] = [];
	const adapter: NavigationAdapter = {
		start: (_listener, label) => {
			seen.push(`start:${label ?? "<first>"}`);
			return { ok: true, status: 0, reason: "installed" };
		},
		stop: (label) => void seen.push(`stop:${label ?? "<first>"}`),
		// The native address, token and all: the leak B1 describes reads it back through `state`.
		state: (label) => {
			seen.push(`state:${label ?? "<first>"}`);
			return {
				url: `http://127.0.0.1:1/?window=${label ?? "worker"}&token=admin-document-token`,
				title: "admin",
				loading: false,
				canGoBack: false,
				canGoForward: false,
			};
		},
		reload: (label) => {
			seen.push(`reload:${label ?? "<first>"}`);
			return true;
		},
		goBack: (label) => {
			seen.push(`goBack:${label ?? "<first>"}`);
			return true;
		},
		goForward: (label) => {
			seen.push(`goForward:${label ?? "<first>"}`);
			return true;
		},
		loadUrl: (url, label) => {
			seen.push(`loadUrl:${label ?? "<first>"}:${url}`);
			return true;
		},
	};
	return { adapter, seen };
}

function bridgeWith(navigation: NavigationAdapter): BridgeHandle {
	return start({
		handlers: [
			testPlugin,
			createWindowPlugin(fakeAdapter(["worker", "admin"])),
			createNavigationPlugin(navigation),
		],
		indexHtml: "<html></html>",
		security: SECURITY,
	});
}

async function command(
	bridge: BridgeHandle,
	token: string,
	plugin: string,
	name: string,
	args: unknown,
): Promise<Response> {
	return await invoke(bridge, headers(bridge, { authorization: `Bearer ${token}` }), {
		plugin,
		command: name,
		args,
	});
}

afterEach(async () => {
	await stopAll();
});

test("a worker cannot reload another window", async () => {
	const { adapter, seen } = navigationAdapter();
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, bridge.mintPageToken("worker"), "navigation", "reload", {
		label: "admin",
	});
	expect(response.status).toBe(403);
	expect(seen).toEqual([]);
});

test("a worker cannot point another window at a bridge path", async () => {
	const { adapter, seen } = navigationAdapter();
	const bridge = bridgeWith(adapter);
	const response = await command(
		bridge,
		bridge.mintPageToken("worker"),
		"navigation",
		"loadUrl",
		{ url: "http://127.0.0.1:1/next", label: "admin" },
	);
	expect(response.status).toBe(403);
	expect(seen).toEqual([]);
});

test("a worker cannot read another window's address", async () => {
	const { adapter, seen } = navigationAdapter();
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, bridge.mintPageToken("worker"), "navigation", "state", {
		label: "admin",
	});
	expect(response.status).toBe(403);
	expect(seen).toEqual([]);
});

test("a worker still reaches its own window", async () => {
	const { adapter, seen } = navigationAdapter();
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, bridge.mintPageToken("worker"), "navigation", "reload", {
		label: "worker",
	});
	expect(response.status).toBe(200);
	expect(seen).toEqual(["reload:worker"]);
});

test("a holder of window:manage may aim another window", async () => {
	const { adapter, seen } = navigationAdapter();
	const bridge = bridgeWith(adapter);
	const response = await command(bridge, bridge.mintPageToken("admin"), "navigation", "state", {
		label: "worker",
	});
	expect(response.status).toBe(200);
	expect((await readJson(response)).result).toMatchObject({ ok: true, title: "admin" });
	expect(seen).toEqual(["state:worker"]);
});

test("open capability tables keep the old cross-window behaviour", async () => {
	const { adapter, seen } = navigationAdapter();
	const open = start({
		handlers: [
			testPlugin,
			createWindowPlugin(fakeAdapter(["worker", "admin"])),
			createNavigationPlugin(adapter),
		],
		indexHtml: "<html></html>",
	});
	const response = await command(open, open.mintPageToken("worker"), "navigation", "reload", {
		label: "admin",
	});
	expect(response.status).toBe(200);
	expect(seen).toEqual(["reload:admin"]);
});
