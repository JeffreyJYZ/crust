/**
 * `window-state` saves and restores that must not lose each other's frame: two writes from one plugin
 * fired together, a second instance writing the same file, and a forget that lands while a restore
 * is reading. Each test is about the file and the window, because a lost or stale frame is invisible
 * from the command result alone.
 */

import { readFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";

import { afterEach, beforeEach, expect, mock, test } from "bun:test";

import { fakeWindow } from "./window-persist-fake.ts";
import { removeRoot, scratchRoot, stateFile, written } from "./window-persist-fixture.ts";

let root = "";
const realFs = { ...fsPromises };
const read = realFs.readFile as (path: string, encoding: BufferEncoding) => Promise<string>;
let gateRead = false;
let gated = false;
let releaseRead: (() => void) | undefined;

// A restore's state read is held open so a forget can land before the frame is applied. The lock is
// the only thing that can stop that ordering, so this is the window the two fixes have to close.
mock.module("node:fs/promises", () => ({
	...realFs,
	readFile: async (path: string, encoding?: string) => {
		const text = await read(path, (encoding ?? "utf8") as BufferEncoding);
		if (gateRead && !gated && path === stateFile(root)) {
			gated = true;
			await new Promise<void>((resolve) => {
				releaseRead = resolve;
			});
		}
		return text;
	},
}));

const { createWindowStatePlugin } = await import("./window-persist.ts");

beforeEach(async () => {
	root = await scratchRoot();
	gateRead = false;
	gated = false;
	releaseRead = undefined;
});

afterEach(async () => {
	mock.restore();
	await removeRoot(root);
});

function entryGone(label: string): boolean {
	try {
		const state = JSON.parse(readFileSync(stateFile(root), "utf8")) as Record<string, unknown>;
		return state[label] === undefined;
	} catch {
		return true;
	}
}

async function waitForForget(label: string): Promise<void> {
	for (let i = 0; i < 100 && !entryGone(label); i += 1) {
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

async function waitForGated(): Promise<void> {
	for (let i = 0; i < 100; i += 1) {
		if (gated && releaseRead !== undefined) return;
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	throw new Error("restore never reached its state read");
}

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

test("a forget landing during a restore read suppresses the stale frame", async () => {
	const adapter = fakeWindow({ main: { x: 1, y: 2, width: 300, height: 200 } });
	const plugin = createWindowStatePlugin({ native: adapter, root });
	await plugin.commands.save({ label: "main" });
	let appliedAfterForget = false;
	const setSize = adapter.setSize;
	adapter.setSize = (label, size) => {
		if (entryGone(label)) appliedAfterForget = true;
		setSize(label, size);
	};

	gateRead = true;
	const restore = plugin.commands.restore({ label: "main" });
	await waitForGated();
	const forget = plugin.commands.forget({ label: "main" });
	await waitForForget("main");
	releaseRead?.();
	await Promise.all([restore, forget]);

	expect(await written(root)).toEqual({});
	expect(appliedAfterForget).toBe(false);
});

test("a forgetAll landing during a restoreAll read suppresses the stale frames", async () => {
	const adapter = fakeWindow({
		main: { x: 1, y: 2, width: 300, height: 200 },
		prefs: { x: 10, y: 20, width: 400, height: 300 },
	});
	const plugin = createWindowStatePlugin({ native: adapter, root });
	await plugin.commands.save({ label: "main" });
	await plugin.commands.save({ label: "prefs" });
	let appliedAfterForget = false;
	const setSize = adapter.setSize;
	adapter.setSize = (label, size) => {
		if (entryGone(label)) appliedAfterForget = true;
		setSize(label, size);
	};

	gateRead = true;
	const restoreAll = plugin.commands.restoreAll();
	await waitForGated();
	const forgetAll = plugin.commands.forgetAll();
	await waitForForget("main");
	releaseRead?.();
	await Promise.all([restoreAll, forgetAll]);

	expect(entryGone("main")).toBe(true);
	expect(appliedAfterForget).toBe(false);
});
