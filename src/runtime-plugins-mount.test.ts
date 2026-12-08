/**
 * The mount's chunking: the stage hook runs between builds without changing the
 * plugin set, a throw inside the chunked build keeps its own reason, and a normal
 * mount still lands its plugins in the registry and the live bridge table. Also the
 * floating-entry regression, pinned without pixels: a plugin mounted after the bridge
 * starts (an entry that awaited first) must reach both tables through the sink, or a
 * shipped app's first invoke waits out the handler wait and refuses.
 */

import { describe, expect, test } from "bun:test";

import { app as singleton } from "@/app.ts";
import { startBridge } from "@/bridge/server.ts";
import type { CrustConfig } from "@/config";
import { definePlugin } from "@/plugins/define";
import { PluginRegistry } from "@/plugins/registry.ts";
import { mountNativePlugins, nativePlugins } from "@/runtime-plugins.ts";
import { startApp } from "@/runtime.ts";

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

describe("a plugin mounted after the bridge starts", () => {
	test("reaches the registry, the handler table and invoke, promptly", async () => {
		const registry = new PluginRegistry();
		const late = definePlugin({ name: "lateprobe", commands: { ping: () => "pong" } });
		let mounted = false;
		const bridge = await startApp({
			config: { ...CONFIG, windows: [{ label: "main", url: "/" }] },
			attachPlatform: false,
			registry,
			entryModule: () => {
				// Floating entry: the import resolves now, the mount lands a turn later,
				// after the fallback has started the bridge from an empty snapshot.
				void (async () => {
					await new Promise((done) => setTimeout(done, 10));
					singleton.use(late);
					mounted = true;
				})();
				return Promise.resolve();
			},
		});

		try {
			const deadline = Date.now() + 5_000;
			while (!mounted && Date.now() < deadline) await new Promise((d) => setTimeout(d, 5));
			expect(mounted).toBe(true);

			// Both tables, so the registry path and the bridge path cannot drift apart.
			expect(registry.has("lateprobe")).toBe(true);
			expect(await registry.invoke("lateprobe", "ping", {}, { emit: () => {} })).toBe("pong");
			expect(bridge.handlers.has("lateprobe.ping")).toBe(true);

			const startedAt = Date.now();
			const response = await fetch(`${bridge.url}/_crust/invoke`, {
				method: "POST",
				headers: {
					origin: bridge.url,
					authorization: `Bearer ${bridge.token}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ plugin: "lateprobe", command: "ping", args: {} }),
			});
			expect(response.status).toBe(200);
			expect(await response.json()).toEqual({ ok: true, result: "pong" });
			// Without the sink this invoke waits out the 5 s handler wait, then refuses.
			expect(Date.now() - startedAt).toBeLessThan(2_000);
		} finally {
			await bridge.stop();
		}
	});
});
