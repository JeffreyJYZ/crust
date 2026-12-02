/**
 * The authoritative window label on `PluginContext`. `window` stays a page-supplied routing hint;
 * `owner` comes from the token binding and is the field a plugin must use for ownership.
 */
import { afterEach, expect, test } from "bun:test";
import { definePlugin } from "../../plugins/define.ts";
import { headers, invoke, readJson, start, stopAll, testPlugin } from "./fixtures.ts";

const who = definePlugin({
	name: "who",
	commands: {
		where: (_args: unknown, ctx) => ({ hint: ctx.window, owner: ctx.owner }),
	},
});

afterEach(async () => {
	await stopAll();
});

test("a body hint naming another window cannot change the authoritative owner", async () => {
	const bridge = start({
		handlers: [testPlugin, who],
		indexHtml: "<html></html>",
	});
	const worker = bridge.mintPageToken("worker");
	const response = await invoke(bridge, headers(bridge, { authorization: `Bearer ${worker}` }), {
		plugin: "who",
		command: "where",
		args: {},
		window: "admin",
	});
	expect(response.status).toBe(200);
	expect((await readJson(response)).result).toEqual({ hint: "admin", owner: "worker" });
});

test("without a hint the owner still comes from the token", async () => {
	const bridge = start({
		handlers: [testPlugin, who],
		indexHtml: "<html></html>",
	});
	const worker = bridge.mintPageToken("worker");
	const response = await invoke(bridge, headers(bridge, { authorization: `Bearer ${worker}` }), {
		plugin: "who",
		command: "where",
		args: {},
	});
	const result = (await readJson(response)).result;
	expect(result.owner).toBe("worker");
	expect(result.hint).toBeUndefined();
});
