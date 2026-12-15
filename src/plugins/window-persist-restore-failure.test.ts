/**
 * `restoreAll` has to survive one window that refuses its frame: the later windows still have saved
 * frames, and the one that failed is named rather than turning the whole command into a failure.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";

import { createWindowStatePlugin } from "./window-persist.ts";
import { fakeWindow } from "./window-persist-fake.ts";
import { removeRoot, scratchRoot } from "./window-persist-fixture.ts";

let root = "";

beforeEach(async () => {
	root = await scratchRoot();
});

afterEach(async () => {
	await removeRoot(root);
});

test("a window that refuses its frame does not stop the later windows restoring", async () => {
	const adapter = fakeWindow({
		main: { x: 120, y: 80, width: 900, height: 640 },
		middle: { x: 10, y: 10, width: 300, height: 200 },
		last: { x: 400, y: 300, width: 420, height: 280 },
	});
	const plugin = createWindowStatePlugin({ native: adapter, root });
	await plugin.commands.save({ label: "main" });
	await plugin.commands.save({ label: "middle" });
	await plugin.commands.save({ label: "last" });
	for (const label of ["main", "middle", "last"]) {
		adapter.windows.set(label, { x: 0, y: 0, width: 200, height: 100 });
	}
	const setSize = adapter.setSize;
	adapter.setSize = (label, size) => {
		if (label === "middle") throw new Error("middle refused its frame");
		setSize(label, size);
	};
	adapter.calls.length = 0;

	expect(await plugin.commands.restoreAll()).toEqual({
		ok: true,
		restored: ["main", "last"],
		missing: [],
		failed: ["middle"],
	});
	expect(adapter.windows.get("main")).toEqual({
		x: 120,
		y: 80,
		width: 900,
		height: 640,
	});
	expect(adapter.windows.get("last")).toEqual({
		x: 400,
		y: 300,
		width: 420,
		height: 280,
	});
	expect(adapter.windows.get("middle")).toEqual({ x: 0, y: 0, width: 200, height: 100 });
	expect(adapter.calls).toEqual([
		"setSize:main:900x640",
		"setPosition:main:120,80",
		"setSize:last:420x280",
		"setPosition:last:400,300",
	]);
});
