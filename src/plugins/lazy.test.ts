/**
 * A plugin that is built on first use: nothing is built at registration, the first command that
 * names one answers in the same turn with the same grants a built plugin has, and a build that
 * throws reaches the caller as a named failure rather than disappearing into launch.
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
				note: (args: unknown) => ({
					heard: (args as { text?: string }).text ?? "",
				}),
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
		).rejects.toMatchObject({
			code: "unknown-command",
		});
	});
});

describe("a deferred plugin behind a bridge", () => {
	test("answers the first invoke without waiting out the mount deadline", async () => {
		const { plugin, builds } = counted();
		const registry = new PluginRegistry().register(plugin);
		const bridge = track(start({ handlers: registry, handlerWaitMs: 5_000 }));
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
		const capabilities: NonNullable<SecurityConfig["capabilities"]> = [
			{ name: "grant", actions: ["deferred:ping"] },
		];
		const bridge = track(
			start({
				handlers: new PluginRegistry().register(plugin),
				security: { capabilities, grants: { main: ["grant"] } },
			}),
		);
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
			.catch((error) => error)) as {
			code?: string;
			message: unknown;
		};
		expect(first.code).toBe("handler-error");
		expect(String(first.message)).toContain(
			'plugin "broken" failed to build: missing native unit',
		);
		const second = (await registry
			.invoke("broken", "ping", {}, ctx)
			.catch((error) => error)) as {
			code?: string;
			message: unknown;
		};
		expect(second.code).toBe("handler-error");
		// The same failure, not a second half-build.
		expect(second).toBe(first);
		expect(attempts).toBe(1);

		// The same failure reaches a page as a typed refusal, and the bridge stays serving others.
		const bridge = track(
			start({
				handlers: registry.register(
					definePlugin({
						name: APP_NAMESPACE,
						commands: { invoke: () => "fine" },
					}),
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
