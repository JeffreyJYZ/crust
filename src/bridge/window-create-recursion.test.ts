/**
 * A child window is not a fresh principal: it calls the same plugin registry with its own document
 * token. This proves that a child created inside the caller's grants cannot repeat the create trick
 * against a more privileged label.
 */
import { afterEach, expect, test } from "bun:test";
import type { SecurityConfig } from "../config/types.ts";
import { createWindowPlugin } from "@/plugins/window.ts";
import { fakeAdapter } from "@/plugins/window-fake.ts";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./server/fixtures.ts";
import { setBridgeToken } from "./window-identity.ts";

const SECURITY: SecurityConfig = {
	capabilities: [
		{ name: "create", actions: ["window:create"] },
		{ name: "secret", actions: ["test:secret"] },
	],
	grants: { worker: ["create"], child: ["create"], admin: ["secret"] },
};

/** Mint a document token bound to `label` the way a configured window navigation does. */
async function documentToken(bridge: { url: string; token: string }, label: string) {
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

afterEach(async () => {
	setBridgeToken(undefined);
	await stopAll();
});

test("a child page cannot repeat a privileged create with its own document token", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
		security: SECURITY,
		windows: [{ label: "child" }, { label: "admin" }],
	});
	setBridgeToken(bridge.token, bridge.url);
	const worker = await documentToken(bridge, "worker");
	const created = await invoke(bridge, headers(bridge, { authorization: `Bearer ${worker}` }), {
		plugin: "window",
		command: "create",
		args: { label: "child" },
	});
	expect(created.status).toBe(200);
	const call = adapter.calls.find((entry) => entry.startsWith("create:child:"));
	if (call === undefined) throw new Error("no child window was created");
	const childToken = /token=([^&]+)/.exec(call)?.[1];
	if (childToken === undefined) throw new Error("the child document carried no token");

	const repeat = await invoke(
		bridge,
		headers(bridge, { authorization: `Bearer ${childToken}` }),
		{
			plugin: "window",
			command: "create",
			args: { label: "admin" },
		},
	);
	expect(repeat.status).toBe(400);
	expect((await readJson(repeat)).result).toMatchObject({
		ok: false,
		code: "unauthorized-label",
		label: "admin",
	});
	expect(adapter.calls.filter((entry) => entry.startsWith("create:admin:"))).toEqual([]);
});
