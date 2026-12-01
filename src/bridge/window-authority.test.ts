/**
 * The `window.create` capability boundary, exercised through a real bridge.
 *
 * A page holding `window:create` used to get the process seed appended to its child URL. The child
 * navigation then minted a document token for whatever label the page named and inherited that
 * label's grants. These tests drive the bridge and the window plugin, not a helper in isolation:
 * the child URL is fetched and its token is used to invoke, so a token that cannot carry authority
 * is a visible failure.
 */
import { afterEach, expect, test } from "bun:test";
import { request as httpRequest } from "node:http";
import type { SecurityConfig } from "../config/types.ts";
import { fakeAdapter } from "@/plugins/window-fake.ts";
import { createWindowPlugin } from "@/plugins/window.ts";
import type { BridgeHandle } from "./server.ts";
import { setBridgeToken } from "./window-identity.ts";
import {
	headers,
	invoke,
	ownOrigin,
	readJson,
	start,
	stopAll,
	testPlugin,
} from "./server/fixtures.ts";

const SECURITY: SecurityConfig = {
	capabilities: [
		{ name: "create", actions: ["window:create"] },
		{ name: "echo", actions: ["test:echo"] },
		{ name: "secret", actions: ["test:secret"] },
	],
	// `child` is exactly `worker` minus nothing; `admin` holds `secret`, which `worker` lacks.
	grants: {
		worker: ["create", "echo"],
		child: ["create", "echo"],
		admin: ["secret"],
		main: ["secret"],
	},
};

/** The labels a page may name. A label in `grants` but not here is not a creatable window. */
const WINDOWS = [{ label: "child" }, { label: "admin" }];

function windowBridge(adapter: ReturnType<typeof fakeAdapter>): BridgeHandle {
	return start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
		security: SECURITY,
		windows: WINDOWS,
	});
}

/** Mint a document token bound to `label` the way a configured window navigation does. */
async function documentToken(bridge: BridgeHandle, label: string): Promise<string> {
	const served = await fetch(
		`${bridge.url}/?token=${bridge.token}&window=${encodeURIComponent(label)}`,
		{ redirect: "manual" },
	);
	if (served.status !== 302) throw new Error(`expected a mint, got ${served.status}`);
	const location = served.headers.get("location");
	if (location === null) throw new Error("the mint carried no Location");
	const token = new URL(location, bridge.url).searchParams.get("token");
	if (token === null) throw new Error("the mint carried no token");
	return token;
}

async function create(bridge: BridgeHandle, token: string, label: string, path = "/x") {
	return await invoke(bridge, headers(bridge, { authorization: `Bearer ${token}` }), {
		plugin: "window",
		command: "create",
		args: { label, url: `${ownOrigin(bridge)}${path}` },
	});
}

function childUrl(adapter: ReturnType<typeof fakeAdapter>, label: string): string {
	const call = adapter.calls.find((entry) => entry.startsWith(`create:${label}:`));
	if (call === undefined) throw new Error(`no window labelled ${label} was created`);
	return call.slice(call.indexOf(":-x-:-:") + ":-x-:-:".length);
}

/**
 * A path-as-is GET. `fetch` folds `//host` into `/host` before it goes on the wire, which is why a
 * browser-level probe misses the protocol-relative redirect; the native WebView sends the URL string
 * byte-exact, so this client does too.
 */
function rawGet(port: number, path: string): Promise<{ status: number; location?: string }> {
	return new Promise((resolve, reject) => {
		const request = httpRequest(
			{ hostname: "127.0.0.1", port, path, method: "GET" },
			(response) => {
				resolve({
					status: response.statusCode ?? 0,
					location: response.headers.location as string | undefined,
				});
				response.resume();
			},
		);
		request.on("error", reject);
		request.end();
	});
}

afterEach(async () => {
	setBridgeToken(undefined);
	await stopAll();
});

/** The test that would have caught the escalation: a privileged label with no live window. */
test("window.create refuses a label whose grants exceed the caller's", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = windowBridge(adapter);
	setBridgeToken(bridge.token, bridge.url);
	const worker = await documentToken(bridge, "worker");
	const before = bridge.documentTokenCount();

	const response = await create(bridge, worker, "admin");
	expect(response.status).toBe(400);
	expect((await readJson(response)).result).toMatchObject({
		ok: false,
		code: "unauthorized-label",
		label: "admin",
	});
	expect(adapter.calls.filter((entry) => entry.startsWith("create:"))).toEqual([]);
	expect(bridge.documentTokenCount()).toBe(before);
});

test("window.create refuses a label the config does not declare as a window", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = windowBridge(adapter);
	setBridgeToken(bridge.token, bridge.url);
	const worker = await documentToken(bridge, "worker");

	const response = await create(bridge, worker, "ghost");
	expect((await readJson(response)).result).toMatchObject({
		ok: false,
		code: "undeclared-window",
		label: "ghost",
	});
	expect(adapter.calls.filter((entry) => entry.startsWith("create:"))).toEqual([]);
});

test("a declared child with grants inside the caller's loads under its own label", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = windowBridge(adapter);
	setBridgeToken(bridge.token, bridge.url);
	const worker = await documentToken(bridge, "worker");

	const created = await create(bridge, worker, "child");
	expect((await readJson(created)).result).toEqual({ ok: true, label: "child", created: true });
	const url = childUrl(adapter, "child");
	const childToken = new URL(url).searchParams.get("token");
	if (childToken === null) throw new Error("the child document carried no token");

	// A non-seeding token is served directly: no mint redirect, and no way to rebind its label.
	const served = await fetch(url, { redirect: "manual" });
	expect(served.status).toBe(200);
	expect(served.headers.get("location")).toBeNull();
	const echo = await invoke(bridge, headers(bridge, { authorization: `Bearer ${childToken}` }), {
		plugin: "test",
		command: "echo",
		args: 1,
	});
	expect(echo.status).toBe(200);
	const secret = await invoke(
		bridge,
		headers(bridge, { authorization: `Bearer ${childToken}` }),
		{
			plugin: "test",
			command: "secret",
		},
	);
	expect(secret.status).toBe(403);
});

test("the document route never sends a minted token to a protocol-relative host", async () => {
	const bridge = start({ handlers: [testPlugin], indexHtml: "<html></html>" });
	const served = await rawGet(bridge.port, `//evil.example/x?token=${bridge.token}`);
	expect(served.status).toBe(302);
	const location = served.location ?? "";
	expect(new URL(location, bridge.url).origin).toBe(ownOrigin(bridge));
});

test("window.create refuses a bridge URL with an authority-absolute path", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = windowBridge(adapter);
	setBridgeToken(bridge.token, bridge.url);
	const worker = await documentToken(bridge, "worker");

	const response = await invoke(bridge, headers(bridge, { authorization: `Bearer ${worker}` }), {
		plugin: "window",
		command: "create",
		args: { label: "child", url: `${ownOrigin(bridge)}//evil.example/x` },
	});
	expect((await readJson(response)).result).toMatchObject({ ok: false, code: "invalid-url" });
	expect(adapter.calls.filter((entry) => entry.startsWith("create:"))).toEqual([]);
});
