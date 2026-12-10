/**
 * A deferred plugin behind a real bridge: the first invoke builds it and answers, the capability gate
 * still applies, a refused call builds nothing, and a build that throws is reported as the failure it
 * is. Split from `lazy.test.ts` at the 200-line cap; the registry-level half lives there.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { APP_NAMESPACE } from "@/app-types.ts";
import type { SecurityConfig } from "@/config/types.ts";
import { definePlugin, type PluginDefinition } from "@/plugins/define";
import { lazyPlugin } from "@/plugins/lazy.ts";
import { PluginRegistry } from "@/plugins/registry.ts";
import { headers, invoke, readJson, start, stopAll, track } from "../bridge/server/fixtures.ts";

afterEach(stopAll);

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

const gated = (plugin: PluginDefinition, actions: string[], grants: string[]) => {
	const capabilities: NonNullable<SecurityConfig["capabilities"]> = [{ name: "grant", actions }];
	return start({
		handlers: new PluginRegistry().register(plugin),
		security: { capabilities, grants: { main: grants } },
	});
};

describe("a deferred plugin behind a bridge", () => {
	test("answers the first invoke without waiting out the mount deadline", async () => {
		const { plugin, builds } = counted();
		const bridge = track(
			start({ handlers: new PluginRegistry().register(plugin), handlerWaitMs: 5_000 }),
		);
		const startedAt = Date.now();
		const response = await invoke(
			bridge,
			headers(bridge, { authorization: `Bearer ${bridge.token}` }),
			{ plugin: "deferred", command: "ping", args: {}, window: "main" },
		);
		expect(response.status).toBe(200);
		expect(await readJson(response)).toEqual({ ok: true, result: "pong" });
		expect(Date.now() - startedAt).toBeLessThan(2_000);
		expect(builds()).toBe(1);
	});

	test("carries the same capability grant a built plugin would", async () => {
		const { plugin } = counted();
		const bridge = track(gated(plugin, ["deferred:ping"], ["grant"]));
		const call = (command: string) =>
			invoke(bridge, headers(bridge, { authorization: `Bearer ${bridge.token}` }), {
				plugin: "deferred",
				command,
				args: {},
				window: "main",
			});
		expect((await call("ping")).status).toBe(200);
		const refused = await call("note");
		expect(refused.status).toBe(403);
		expect((await readJson(refused)).error.message).toContain("deferred:note");
	});

	test("a refused call never builds the plugin it names", async () => {
		const { plugin, builds } = counted();
		const bridge = track(gated(plugin, ["somebody-else:ping"], ["grant"]));
		const response = await invoke(
			bridge,
			headers(bridge, { authorization: `Bearer ${bridge.token}` }),
			{ plugin: "deferred", command: "ping", args: {}, window: "main" },
		);
		expect(response.status).toBe(403);
		expect((await readJson(response)).error.code).toBe("forbidden");
		// Building a native half for a caller that may not use it is the cost this ordering saves.
		expect(builds()).toBe(0);
	});

	test("a plugin that would fail to build answers forbidden, not handler-error", async () => {
		let attempts = 0;
		const broken = lazyPlugin("broken", () => {
			attempts += 1;
			throw new Error("missing native unit");
		});
		const bridge = track(gated(broken, ["broken:ping"], []));
		const response = await invoke(
			bridge,
			headers(bridge, { authorization: `Bearer ${bridge.token}` }),
			{ plugin: "broken", command: "ping", args: {}, window: "main" },
		);
		expect(response.status).toBe(403);
		expect((await readJson(response)).error.code).toBe("forbidden");
		expect(attempts).toBe(0);
	});
});

describe("a deferred plugin that cannot build", () => {
	test("names itself on the call, and does not half-build on the next one", async () => {
		let attempts = 0;
		const broken = lazyPlugin("broken", () => {
			attempts += 1;
			throw new Error("missing native unit");
		});
		const registry = new PluginRegistry().register(broken);
		const ctx = { emit: () => {} };
		const first = (await registry
			.invoke("broken", "ping", {}, ctx)
			.catch((error) => error)) as { code?: string; message: unknown };
		expect(first.code).toBe("handler-error");
		expect(String(first.message)).toContain(
			'plugin "broken" failed to build: missing native unit',
		);
		const second = (await registry
			.invoke("broken", "ping", {}, ctx)
			.catch((error) => error)) as { code?: string; message: unknown };
		expect(second.code).toBe("handler-error");
		// The same failure, not a second half-build.
		expect(second).toBe(first);
		expect(attempts).toBe(1);

		// The same failure reaches a page as a typed refusal, and the bridge stays serving others.
		const bridge = track(
			start({
				handlers: registry.register(
					definePlugin({ name: APP_NAMESPACE, commands: { invoke: () => "fine" } }),
				),
			}),
		);
		const response = await invoke(
			bridge,
			headers(bridge, { authorization: `Bearer ${bridge.token}` }),
			{ plugin: "broken", command: "ping", args: {}, window: "main" },
		);
		expect(response.status).toBe(500);
		const body = await readJson(response);
		expect(body.error.code).toBe("handler-error");
		expect(JSON.stringify(body.error)).toContain("broken");
	});
});
