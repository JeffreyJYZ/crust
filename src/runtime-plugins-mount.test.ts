/**
 * The mount's chunking: the stage hook runs between builds without changing the
 * plugin set, a throw inside the chunked build keeps its own reason, and a normal
 * mount still lands its plugins in the registry and the live bridge table.
 */

import { describe, expect, test } from "bun:test";

import { startBridge } from "@/bridge/server.ts";
import type { CrustConfig } from "@/config";
import { definePlugin } from "@/plugins/define";
import { PluginRegistry } from "@/plugins/registry.ts";
import { mountNativePlugins, nativePlugins } from "@/runtime-plugins.ts";

const CONFIG: CrustConfig = {
	app: { id: "land.jyz.mount-chunking", name: "mount-chunking", version: "0.0.0" },
	windows: [],
};

describe("nativePlugins stage hook", () => {
	test("runs between builds and changes no plugin", async () => {
		const plain = await nativePlugins([], undefined, {}, "linux");
		let turns = 0;
		const chunked = await nativePlugins([], undefined, {}, "linux", async () => {
			turns += 1;
		});
		expect(chunked.map((plugin) => plugin.name)).toEqual(plain.map((plugin) => plugin.name));
		expect(turns).toBeGreaterThan(1);
	});

	test("a build that throws after a turn keeps its own reason", async () => {
		let turns = 0;
		const failed = nativePlugins([], undefined, {}, "linux", async () => {
			turns += 1;
			if (turns === 2) throw new Error("hook exploded");
		});
		await expect(failed).rejects.toThrow("hook exploded");
		expect(turns).toBe(2);
	});
});

describe("mountNativePlugins", () => {
	test("registers the late plugins in the registry and the bridge", async () => {
		const registry = new PluginRegistry().register(
			// A bridge answers only when it starts with a handler, so the registry carries one.
			definePlugin({ name: "seed", commands: { noop: () => undefined } }),
		);
		const bridge = startBridge({ handlers: registry });
		try {
			await mountNativePlugins({ config: CONFIG, platform: undefined, registry, bridge });
			expect(registry.has("shell")).toBe(true);
			expect(bridge.handlers.has("shell.spawn")).toBe(true);
		} finally {
			await bridge.stop();
		}
	});
});
