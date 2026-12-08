import { expect, test } from "bun:test";
import { corePluginsFor } from "./core.ts";
import { definePlugin } from "./define.ts";
import { mountable, reservedPluginNames } from "./mountable.ts";
import { windowPlugin } from "./window.ts";

test("every core plugin name is reserved, with and without the testing gate", () => {
	for (const env of [{}, { CRUST_TEST: "1" }]) {
		const reserved = reservedPluginNames(env);
		for (const plugin of corePluginsFor(env)) {
			expect(reserved.has(plugin.name)).toBe(true);
		}
	}
});

test("the window namespace is reserved and the testing gate matches corePlugins", () => {
	expect(reservedPluginNames({}).has(windowPlugin.name)).toBe(true);
	expect(reservedPluginNames({}).has("testing")).toBe(false);
	expect(reservedPluginNames({ CRUST_TEST: "1" }).has("testing")).toBe(true);
});

test("a project plugin cannot claim a built-in namespace", () => {
	const plugin = definePlugin({ name: "fs", commands: { ping: () => true } });
	expect(() => mountable(plugin, new Map())).toThrow('app.use: "fs" is a built-in plugin');
});
