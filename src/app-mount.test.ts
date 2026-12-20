/**
 * The startup overlap: a deferred mount runs after the windows are created and before
 * `ready`, so the plugin build sits inside the page's first-document fetch instead of
 * ahead of it, and a throwing mount still leaves no window behind.
 */

import { describe, expect, test } from "bun:test";

import { createApp } from "@/app.ts";
import type { CrustConfig } from "@/config";
import { definePlugin, type PluginDefinition } from "@/plugins/define.ts";
import type { Platform } from "./app-types.ts";

const CONFIG: CrustConfig = {
	app: { id: "land.jyz.app-mount", name: "app-mount", version: "0.0.0" },
	windows: [{ label: "main", url: "/" }],
};

function fakePlatform(events: string[]): Platform {
	return {
		start: async () => void events.push("platform.start"),
		pump: () => {},
		createWindow: (options) => {
			events.push(`createWindow:${options.label}`);
			return { label: options.label };
		},
		window: (label) => ({ label }),
		destroy: () => {},
		quit: () => {},
	};
}

describe("deferMount", () => {
	test("runs after the windows exist and before ready", async () => {
		const events: string[] = [];
		const app = createApp(fakePlatform(events), CONFIG, {
			url: "http://127.0.0.1:1",
			token: "t",
		});
		app.deferMount(async () => {
			events.push("mount");
		});
		app.on("ready", () => void events.push("ready"));

		await app.run();
		app.quit();

		expect(events).toEqual(["platform.start", "createWindow:main", "mount", "ready"]);
	});

	test("a throwing mount rejects run and closes the windows", async () => {
		const destroyed: string[] = [];
		const platform = {
			...fakePlatform([]),
			destroy: (label: string) => void destroyed.push(label),
		};
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => {
			throw new Error("mount failed");
		});

		await expect(app.run()).rejects.toThrow("mount failed");
		expect(destroyed).toEqual(["main"]);
	});

	test("is refused once run() has started", async () => {
		const app = createApp(fakePlatform([]), CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		await app.run();
		expect(() => app.deferMount(async () => {})).toThrow(/app\.run\(\)/);
		app.quit();
	});

	test("a turn runs between mounts, so the second sees what the first scheduled", async () => {
		const events: string[] = [];
		let turned = false;
		const app = createApp(fakePlatform(events), CONFIG, {
			url: "http://127.0.0.1:1",
			token: "t",
		});
		app.deferMount(async () => {
			events.push("mount1");
			setImmediate(() => {
				turned = true;
				events.push("turn");
			});
		});
		app.deferMount(async () => {
			events.push(turned ? "mount2:after-turn" : "mount2:same-turn");
		});

		await app.run();
		app.quit();

		expect(events).toContain("mount2:after-turn");
	});

	test("no turn after the last mount: ready does not wait on a timer", async () => {
		const events: string[] = [];
		const app = createApp(fakePlatform(events), CONFIG, {
			url: "http://127.0.0.1:1",
			token: "t",
		});
		app.deferMount(async () => {
			setImmediate(() => events.push("turn"));
		});
		app.on("ready", () => void events.push("ready"));

		await app.run();
		app.quit();

		// The window setup is in the same log; only the mount's turn and ready matter here.
		expect(events.filter((event) => event === "turn" || event === "ready")).toEqual(["ready"]);
	});
});

describe("the launch pump", () => {
	test("starts before the windows and the mounts, and ready stays last", async () => {
		const events: string[] = [];
		const platform: Platform = {
			...fakePlatform(events),
			pump: () => void events.push("pump"),
		};
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => void events.push("mount"));
		app.on("ready", () => void events.push("ready"));

		await app.run();
		app.quit();

		expect(events).toEqual(["platform.start", "pump", "createWindow:main", "mount", "ready"]);
	});

	test("a throwing mount stops the pump it started", async () => {
		let stops = 0;
		const platform: Platform & { stopPump: () => void } = {
			...fakePlatform([]),
			stopPump: () => void stops++,
		};
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => {
			throw new Error("mount failed");
		});

		await expect(app.run()).rejects.toThrow("mount failed");
		expect(stops).toBe(1);
	});
});

/**
 * The live plugin sink: the bridge snapshots `plugins()` when it starts, so a plugin an entry
 * mounts after an await (a floating `main()`, the shape every scaffold template ships) missed
 * the table and answered `unknown-command` in a shipped app that never painted. Mounts after
 * the sink is set register live; mounts before it ride the snapshot, as before.
 */
describe("setPluginSink", () => {
	test("a mount after the sink is set reaches it; one before does not", () => {
		const app = createApp(fakePlatform([]), CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		const early = definePlugin({ name: "early", commands: { ping: () => true } });
		const late = definePlugin({ name: "late", commands: { ping: () => true } });
		app.use(early);

		const sunk: PluginDefinition[] = [];
		app.setPluginSink((plugin) => sunk.push(plugin));
		app.use(late);

		expect(sunk).toEqual([late]);
		expect(app.plugins().map((plugin) => plugin.name)).toEqual(["early", "late"]);
	});
});
