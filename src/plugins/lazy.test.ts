/**
 * A plugin that is built on first use: nothing is built at registration, and the first command that
 * names one answers in the same turn. The bridge half, its grants and its failure surface live in
 * `lazy-bridge.test.ts`; this file pins the registry seam alone.
 */

import { describe, expect, test } from "bun:test";

import { definePlugin, type PluginDefinition } from "@/plugins/define";
import { lazyPlugin } from "@/plugins/lazy.ts";
import { PluginRegistry } from "@/plugins/registry.ts";

/** A plugin that counts its builds and answers synchronously, the shape a real one has. */
function counted(): { plugin: PluginDefinition; builds: () => number } {
	let builds = 0;
	const plugin = lazyPlugin("deferred", () => {
		builds += 1;
		return definePlugin({
			name: "deferred",
			commands: {
				ping: () => "pong",
				note: (args: unknown) => ({ heard: (args as { text?: string }).text ?? "" }),
			},
		});
	});
	return { plugin, builds: () => builds };
}

describe("a deferred plugin", () => {
	test("registration builds nothing and keeps its name selectable", () => {
		const { plugin, builds } = counted();
		const registry = new PluginRegistry().register(
			plugin,
			definePlugin({ name: "seed", commands: { noop: () => 1 } }),
		);
		expect(builds()).toBe(0);
		expect(registry.has("deferred")).toBe(true);
		expect(registry.size).toBe(2);
	});

	test("the first command builds it once and answers in the same turn", async () => {
		const { plugin, builds } = counted();
		const registry = new PluginRegistry().register(plugin);
		const ctx = { emit: () => {} };
		expect(await registry.invoke("deferred", "ping", {}, ctx)).toBe("pong");
		expect(builds()).toBe(1);
		expect(await registry.invoke("deferred", "note", { text: "hi" }, ctx)).toEqual({
			heard: "hi",
		});
		expect(builds()).toBe(1);
	});

	test("an unknown command is still unknown-command, and does not leak the surface", async () => {
		const { plugin } = counted();
		const registry = new PluginRegistry().register(plugin);
		await expect(
			registry.invoke("deferred", "nope", {}, { emit: () => {} }),
		).rejects.toMatchObject({ code: "unknown-command" });
	});
});
