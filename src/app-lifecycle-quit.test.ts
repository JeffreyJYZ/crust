/**
 * The end-to-end backend cases for the reported windowless defect: a native
 * terminate request reaches one `app.quit()`, and a Dock click with no window
 * recreates one unless the app owns `reopen` itself. Split from `app-run.test.ts`
 * so that file and this one stay under the line cap.
 */

import { describe, expect, test } from "bun:test";
import { waitFor } from "../scripts/harness/wait.ts";

import { createApp } from "@/app.ts";
import type { CrustConfig } from "@/config";
import type { AppEvent, Platform } from "./app-types.ts";

const CONFIG: CrustConfig = {
	app: { id: "land.jyz.lifecycle-quit", name: "lifecycle-quit", version: "0.0.0" },
	windows: [{ label: "main", url: "/" }],
};

interface Fake extends Platform {
	quits: number;
	open: Set<string>;
}

function fakePlatform(events: AppEvent[]): Fake {
	const open = new Set<string>(["main"]);
	const platform: Fake = {
		quits: 0,
		open,
		start: async () => {},
		pump: () => {},
		createWindow: (options) => {
			open.add(options.label);
			return { label: options.label };
		},
		window: (label) => (open.has(label) ? { label } : undefined),
		destroy: (label) => void open.delete(label),
		quit: () => void platform.quits++,
		windowLabels: () => [...open],
		lifecycle: (() => {
			let drained = false;
			return () => ({
				take: () => {
					if (drained) return [];
					drained = true;
					return events;
				},
			});
		})(),
	};
	return platform;
}

const bridge = { url: "http://127.0.0.1:1", token: "t" };

describe("the windowless quit path", () => {
	test("a native before-quit drives one quit and one before-quit fan-out", async () => {
		const platform = fakePlatform(["before-quit"]);
		const app = createApp(platform, CONFIG, bridge);
		let heard = 0;
		app.on("before-quit", () => void heard++);

		await app.run();
		await waitFor(() => (platform.quits >= 1 ? platform.quits : null), 2000, "native quit");

		expect(platform.quits).toBe(1);
		expect(heard).toBe(1);
	});

	test("a Dock click with no window recreates a window through the default reopen", async () => {
		const platform = fakePlatform(["reopen"]);
		const app = createApp(platform, CONFIG, bridge);

		await app.run();
		platform.open.clear();
		await waitFor(() => (platform.open.has("main") ? true : null), 2000, "reopen created main");
		expect(platform.open.has("main")).toBe(true);
		app.quit();
	});

	test("an app's own reopen listener replaces the default", async () => {
		const platform = fakePlatform(["reopen"]);
		const app = createApp(platform, CONFIG, bridge);
		let heard = 0;
		app.on("reopen", () => void heard++);

		await app.run();
		platform.open.clear();
		await waitFor(() => (heard >= 1 ? heard : null), 2000, "custom reopen listener");
		expect(platform.open.has("main")).toBe(false);
		app.quit();
	});
});
