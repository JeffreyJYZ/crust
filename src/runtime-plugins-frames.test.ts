/**
 * The frame memory seam, composed the way a launch composes it. `createWindowStatePlugin` is the only
 * thing that arms the memory `app.run` reads when a dev restart quits, so the plugin cannot be built
 * on first page call: a page that never asks for `window-state` still resizes its window, and the
 * restart must remember it.
 *
 * The break this pins was real. Deferring `window-state` left `frameMemory()` undefined while
 * `app.run` saved, so `crust dev` stopped remembering a resized window. A hand-built plugin would
 * not catch it: the fault was in the composition, not the plugin. This composes `darwinPlugins`,
 * resizes through the fake platform, saves the way the runtime does, and reads the store back.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { DarwinPlatform } from "@/platform/darwin";
import { definePlugin } from "@/plugins/define";
import type { WindowNative } from "@/plugins/window";
import { frameMemory, setFrameMemory } from "@/plugins/window-frame-memory";
import { STATE_FILE } from "@/plugins/window-persist-store";
import { darwinPlugins } from "@/runtime-plugins-darwin.ts";

afterEach(() => setFrameMemory(undefined));

const dummy = (name: string) => definePlugin({ name, commands: { noop: () => undefined } });

/** The frame calls `createFrameMemory` reads, over a mutable frame the test can resize. */
function fakeWindowAdapter(frame: { x: number; y: number; width: number; height: number }) {
	return {
		list: () => ["main"],
		getSize: () => ({ width: frame.width, height: frame.height }),
		getPosition: () => ({ x: frame.x, y: frame.y }),
		setSize: (_label: string, size: { width: number; height: number }) => {
			frame.width = size.width;
			frame.height = size.height;
		},
		setPosition: (_label: string, point: { x: number; y: number }) => {
			frame.x = point.x;
			frame.y = point.y;
		},
	} as unknown as WindowNative;
}

test("a resized frame reaches the store through the composed darwin set", async () => {
	const dir = mkdtempSync(join(tmpdir(), "crust-frames-"));
	const saved = process.env.CRUST_WINDOW_STATE_DIR;
	process.env.CRUST_WINDOW_STATE_DIR = dir;
	const frame = { x: 20, y: 30, width: 640, height: 480 };
	try {
		const plugins = await darwinPlugins({
			core: [],
			platform: {} as DarwinPlatform,
			appRoot: dir,
			appId: "land.jyz.frames",
			fsScope: undefined,
			scoped: (plugin) => plugin,
			features: [],
			shellPlugin: dummy("shell"),
			sidecarPlugin: dummy("sidecar"),
			updaterPlugins: [],
			keychainPlugin: dummy("keychain"),
			data: {
				store: dummy("store"),
				database: dummy("database"),
				stronghold: dummy("stronghold"),
			},
			windowAdapter: fakeWindowAdapter(frame),
		});
		expect(plugins.some((plugin) => plugin.name === "window-state")).toBe(true);

		// The regression: with `window-state` deferred, nothing had armed this by the time `app.run`
		// saved on quit, so the resized frame was never written.
		const memory = frameMemory();
		expect(memory).toBeDefined();

		// The human resizes the window after launch, then quits the dev run.
		frame.x = 12;
		frame.y = 20;
		frame.width = 900;
		frame.height = 610;
		await memory?.saveAll();

		const state = JSON.parse(readFileSync(join(dir, STATE_FILE), "utf8")) as Record<
			string,
			unknown
		>;
		expect(state.main).toEqual({ x: 12, y: 20, width: 900, height: 610 });
	} finally {
		if (saved === undefined) delete process.env.CRUST_WINDOW_STATE_DIR;
		else process.env.CRUST_WINDOW_STATE_DIR = saved;
		rmSync(dir, { recursive: true, force: true });
	}
});
