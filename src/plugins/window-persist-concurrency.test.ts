/**
 * `window-state` saves that must not lose each other: two writes from one plugin fired together, and a
 * second instance writing the same file. Each test is about what the file holds after the race, because
 * a lost frame is invisible from the result alone.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";

import { createWindowStatePlugin } from "./window-persist.ts";
import { fakeWindow } from "./window-persist-fake.ts";
import { removeRoot, scratchRoot, written } from "./window-persist-fixture.ts";

let root = "";

beforeEach(async () => {
	root = await scratchRoot();
});

afterEach(async () => {
	await removeRoot(root);
});

test("two saves fired together do not lose each other's frame", async () => {
	const adapter = fakeWindow({
		main: { x: 1, y: 2, width: 300, height: 200 },
		prefs: { x: 10, y: 20, width: 400, height: 300 },
	});
	const plugin = createWindowStatePlugin({ native: adapter, root });

	await Promise.all([
		plugin.commands.save({ label: "main" }),
		plugin.commands.save({ label: "prefs" }),
	]);

	expect(await written(root)).toEqual({
		main: { x: 1, y: 2, width: 300, height: 200 },
		prefs: { x: 10, y: 20, width: 400, height: 300 },
	});
});

test("a save in a second instance is not clobbered", async () => {
	const main = fakeWindow({ main: { x: 1, y: 2, width: 300, height: 200 } });
	const prefs = fakeWindow({
		prefs: { x: 10, y: 20, width: 400, height: 300 },
	});
	const one = createWindowStatePlugin({ native: main, root });
	const two = createWindowStatePlugin({ native: prefs, root });

	await Promise.all([
		one.commands.save({ label: "main" }),
		two.commands.save({ label: "prefs" }),
	]);

	expect(await written(root)).toEqual({
		main: { x: 1, y: 2, width: 300, height: 200 },
		prefs: { x: 10, y: 20, width: 400, height: 300 },
	});
});
