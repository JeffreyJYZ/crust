/**
 * A grants entry declares a window label without opening one at startup. That is what a page-created
 * child needs: putting it in `config.windows` would make the create a duplicate. This test drives the
 * real bridge with only `main` configured and the other labels declared in grants.
 */
import { afterEach, expect, test } from "bun:test";
import type { SecurityConfig } from "../config/types.ts";
import { fakeAdapter } from "@/plugins/window-fake.ts";
import { createWindowPlugin } from "@/plugins/window.ts";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./server/fixtures.ts";
import { setBridgeToken } from "./window-identity.ts";

const SECURITY: SecurityConfig = {
	capabilities: [
		{ name: "create", actions: ["window:create"] },
		{ name: "secret", actions: ["test:secret"] },
	],
	grants: { main: ["create"], child: ["create"], master: ["create", "secret"] },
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

test("a grants-only child opens; a label with an extra grant is refused", async () => {
	const adapter = fakeAdapter(["main"]);
	const bridge = start({
		handlers: [testPlugin, createWindowPlugin(adapter)],
		indexHtml: "<html></html>",
		security: SECURITY,
		windows: [{ label: "main" }],
	});
	setBridgeToken(bridge.token, bridge.url);
	const main = await documentToken(bridge, "main");
	const request = (label: string) =>
		invoke(bridge, headers(bridge, { authorization: `Bearer ${main}` }), {
			plugin: "window",
			command: "create",
			args: { label, url: `/child/${label}` },
		});

	const allowed = await request("child");
	expect((await readJson(allowed)).result).toEqual({ ok: true, label: "child", created: true });
	const denied = await request("master");
	expect((await readJson(denied)).result).toMatchObject({
		ok: false,
		code: "unauthorized-label",
		label: "master",
	});
	expect(adapter.calls.filter((entry) => entry.startsWith("create:master:"))).toEqual([]);
});
