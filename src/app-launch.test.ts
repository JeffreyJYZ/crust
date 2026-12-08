/**
 * The post-first-paint mount: the pump runs from the launch, the mounts wait for its first
 * painted turn, and `ready` follows them. A platform with no paint report mounts at once, and
 * a throwing mount after the frame still fails the launch with its own reason.
 */

import { describe, expect, test } from "bun:test";

import { createApp } from "@/app.ts";
import type { CrustConfig } from "@/config";
import type { Platform } from "./app-types.ts";

const CONFIG: CrustConfig = {
	app: { id: "land.jyz.app-launch", name: "app-launch", version: "0.0.0" },
	windows: [{ label: "main", url: "/" }],
};

/** A platform that reports paint on demand: nothing mounts until `paint()`. */
function paintPlatform(events: string[]): Platform & { paint: () => void } {
	let listener: (() => void) | undefined;
	return {
		start: async () => void events.push("platform.start"),
		pump: () => void events.push("pump"),
		stopPump: () => void events.push("stopPump"),
		afterFirstPaint: (listen) => {
			listener = listen;
			events.push("armed");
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

/** Let the launch reach `event`: some launch steps import real darwin modules, so wait on real time. */
async function flushUntil(events: string[], event: string): Promise<void> {
	const deadline = Date.now() + 5000;
	while (!events.includes(event) && Date.now() < deadline) {
		await new Promise((done) => setTimeout(done, 5));
	}
}

describe("the post-first-paint mount", () => {
	test("mounts wait for the first painted turn, and ready follows them", async () => {
		const events: string[] = [];
		const platform = paintPlatform(events);
		const app = createApp(platform, CONFIG, { url: "http://127.0.0.1:1", token: "t" });
		app.deferMount(async () => void events.push("mount"));
		app.on("ready", () => void events.push("ready"));

		const running = app.run();
		await flushUntil(events, "armed");
		// The pump is already running from the launch, and no frame has been painted.
		expect(events).toEqual(["platform.start", "pump", "createWindow:main", "armed"]);

		platform.paint();
		await running;
		expect(events).toEqual([
			"platform.start",
			"pump",
			"createWindow:main",
			"armed",
			"mount",
			"ready",
		]);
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
		await flushUntil(events, "armed");
		platform.paint();
		await expect(running).rejects.toThrow("mount failed");
		expect(events).toContain("stopPump");
		expect(events).toContain("destroy:main");
		expect(events).not.toContain("ready");
	});
});
