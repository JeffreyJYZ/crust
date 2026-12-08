/**
 * The startup overlap: a deferred mount runs after the windows are created and before
 * `ready`, so the plugin build sits inside the page's first-document fetch instead of
 * ahead of it, and a throwing mount still leaves no window behind.
 */

import { describe, expect, test } from "bun:test";

import { createApp } from "@/app.ts";
import type { CrustConfig } from "@/config";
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

/** A platform that reports paint on demand: the pump starts, nothing mounts until `paint()`. */
function paintPlatform(events: string[]): Platform & { paint: () => void } {
	let listener: (() => void) | undefined;
	return {
		start: async () => void events.push("platform.start"),
		pump: () => void events.push("pump"),
		stopPump: () => void events.push("stopPump"),
		afterFirstPaint: (listen) => {
			listener = listen;
			return true;
		},
		createWindow: (options) => {
			events.push(`createWindow:${options.label}`);
			return { label: options.label };
		},
		window: (label) => ({ label }),
		destroy: (label) => void events.push(`destroy:${label}`),
		quit: () => {},
		paint: () => listener?.(),
	};
}

/** Let the launch reach `event`; the fake schedules no timer, so a real turn is the only wait. */
async function flushUntil(events: string[], event: string): Promise<void> {
	for (let i = 0; i < 50 && !events.includes(event); i++) {
		await new Promise((done) => setImmediate(done));
	}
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

	test("mounts wait for the first painted frame, and ready follows them", async () => {
		const events: string[] = [];
		const platform = paintPlatform(events);
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => void events.push("mount"));
		app.on("ready", () => void events.push("ready"));

		const running = app.run();
		await flushUntil(events, "pump");
		// The pump has started and the frame has not been painted: nothing mounts yet.
		expect(events).toEqual(["platform.start", "createWindow:main", "pump"]);

		platform.paint();
		await running;
		expect(events).toEqual(["platform.start", "createWindow:main", "pump", "mount", "ready"]);
		app.quit();
	});

	test("a mount that throws after the frame rejects with its reason, closes the window and stops the pump", async () => {
		const events: string[] = [];
		const platform = paintPlatform(events);
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => {
			throw new Error("mount failed");
		});
		app.on("ready", () => void events.push("ready"));

		const running = app.run();
		await flushUntil(events, "pump");
		platform.paint();
		await expect(running).rejects.toThrow("mount failed");
		expect(events).toContain("stopPump");
		expect(events).toContain("destroy:main");
		expect(events).not.toContain("ready");
	});

	test("without a paint hook the old order holds: mount, ready, then the pump", async () => {
		const events: string[] = [];
		const platform = { ...fakePlatform(events), pump: () => void events.push("pump") };
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => void events.push("mount"));
		app.on("ready", () => void events.push("ready"));

		await app.run();
		expect(events).toEqual(["platform.start", "createWindow:main", "mount", "ready", "pump"]);
		app.quit();
	});
});
