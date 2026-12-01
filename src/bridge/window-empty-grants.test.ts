/**
 * Decision: a label in `security.grants` with no capability names is a declared child with no
 * authority. The empty set is a subset of every caller's grants, so `window.create` allows it; the
 * child token binds to that label and `allows` finds no patterns for it. Pin both halves so the
 * vacuous subset test is a deliberate choice, not an accident.
 */
import { afterEach, expect, test } from "bun:test";
import exampleConfig from "../../examples/multi-window/crust.config.ts";
import type { SecurityConfig } from "../config/types.ts";
import { fakeAdapter } from "@/plugins/window-fake.ts";
import { createWindowPlugin } from "@/plugins/window.ts";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./server/fixtures.ts";

const SECURITY: SecurityConfig = {
	capabilities: [
		{ name: "create", actions: ["window:create"] },
		{ name: "echo", actions: ["test:echo"] },
	],
	grants: { main: ["create", "echo"], powerless: [] },
};

afterEach(async () => {
	await stopAll();
});

test("a declared label with no grants opens but holds no authority", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
		security: SECURITY,
		windows: [{ label: "main" }],
	});
	const main = bridge.mintPageToken("main");
	const auth = (token: string) => headers(bridge, { authorization: `Bearer ${token}` });

	const control = await invoke(bridge, auth(main), {
		plugin: "test",
		command: "echo",
		args: 1,
	});
	expect(control.status).toBe(200);

	const created = await invoke(bridge, auth(main), {
		plugin: "window",
		command: "create",
		args: { label: "powerless" },
	});
	expect((await readJson(created)).result).toEqual({
		ok: true,
		label: "powerless",
		created: true,
	});

	const call = adapter.calls.find((entry) => entry.startsWith("create:powerless:"));
	if (call === undefined) throw new Error("no window labelled powerless was created");
	const url = call.slice(call.indexOf(":-x-:-:") + ":-x-:-:".length);
	const child = new URL(url, bridge.url).searchParams.get("token");
	if (child === null) throw new Error("the child document carried no token");

	const echo = await invoke(bridge, auth(child), {
		plugin: "test",
		command: "echo",
		args: 1,
	});
	expect(echo.status).toBe(403);
});

test("the shipped multi-window example can create its declared scout label", async () => {
	const adapter = fakeAdapter(["main", "inspector"]);
	const bridge = start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
		security: exampleConfig.security,
		windows: exampleConfig.windows,
	});
	const main = bridge.mintPageToken("main");

	const created = await invoke(bridge, headers(bridge, { authorization: `Bearer ${main}` }), {
		plugin: "window",
		command: "create",
		args: { label: "scout", url: "/?window=scout" },
	});
	expect((await readJson(created)).result).toEqual({
		ok: true,
		label: "scout",
		created: true,
	});
});
