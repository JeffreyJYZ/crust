/**
 * The two names a sweep or a page relies on, checked without building a plugin or launching a window:
 * every namespace the darwin lazy set declares, and every namespace the Butter table drives, must be
 * a built-in name the reserved set already claims. A typo in a lazy declaration invents a namespace
 * nothing can call, which is how `shortcut` shipped as `shortcuts` and the live sweep reported the
 * whole shortcut row NO-PLUGIN while the plugin itself was fine. The live sweep still proves the
 * commands answer; this proves the names exist, cheaply enough to run on every change.
 */
import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";

import { reservedPluginNames } from "../src/plugins/mountable.ts";
import type { WindowNative } from "../src/plugins/window.ts";
import { darwinLazyPlugins } from "../src/runtime-plugins-darwin-set.ts";

import { SWEEP } from "./butter-sweep-commands.ts";

const RESERVED = reservedPluginNames();

/** A native half that arms nothing: this test only needs names, never a handler. */
const IDLE_ARM = { armed: false, status: 0, reason: "names test" };

/** The lazy set as a launch composes it, with stubs: nothing here builds or touches AppKit. */
function lazyNames(): string[] {
	return darwinLazyPlugins({
		appRoot: "/tmp/crust-names",
		appId: "land.jyz.names",
		fsScope: undefined,
		guard: undefined,
		crashNative: { arm: () => IDLE_ARM, disarm: () => IDLE_ARM },
		webviewFor: () => null,
		windowAdapter: () => ({}) as WindowNative,
	}).map((plugin) => plugin.name);
}

test("every namespace the darwin lazy set declares is a built-in name", () => {
	const names = lazyNames();
	expect(names.length).toBeGreaterThan(0);
	expect(names.filter((name) => !RESERVED.has(name))).toEqual([]);
});

test("every namespace the Butter table drives is a built-in name", () => {
	const driven = SWEEP.map((entry) => entry.command.slice(0, entry.command.indexOf(".")));
	expect(driven.length).toBeGreaterThan(0);
	expect([...new Set(driven)].filter((name) => !RESERVED.has(name))).toEqual([]);
});

test("no sweep script fakes NODE_ENV to escape the test-run policy", async () => {
	const dir = new URL(".", import.meta.url).pathname;
	const files = (await readdir(dir)).filter(
		(name) => name.startsWith("butter-sweep") && name.endsWith(".ts"),
	);
	expect(files.length).toBeGreaterThan(0);
	const fake = /NODE_ENV\s*(?:=|:)\s*["']production["']/;
	const offenders: string[] = [];
	for (const file of files) {
		const text = await Bun.file(`${dir}${file}`).text();
		if (fake.test(text)) offenders.push(file);
	}
	expect(offenders).toEqual([]);
});
