/**
 * The fullscreen fix as an invariant rather than a literal: a window can only enter real macOS
 * fullscreen when its collection behaviour carries `fullScreenPrimary` and not
 * `fullScreenAuxiliary`. The auxiliary bit (256) is what made the green button a zoom `+`, so that
 * assertion is the one that would have caught the shipped bug; the control at the bottom proves the
 * check can still see it, which a test that merely restated the constant could not.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { collectionBehavior } from "./window-create.ts";

const CAN_JOIN_ALL_SPACES = 1;
const MOVE_TO_ACTIVE_SPACE = 2;
const FULL_SCREEN_PRIMARY = 128;
const FULL_SCREEN_AUXILIARY = 256;

describe("the window's collection behaviour", () => {
	const behavior = collectionBehavior();

	test("is fullscreen-primary", () => {
		expect(behavior & FULL_SCREEN_PRIMARY).toBe(FULL_SCREEN_PRIMARY);
	});

	test("is not a fullscreen auxiliary, the bit that turned the green button into a zoom", () => {
		expect(behavior & FULL_SCREEN_AUXILIARY).toBe(0);
	});

	test("does not claim every Space, which contradicts a fullscreen transition", () => {
		expect(behavior & CAN_JOIN_ALL_SPACES).toBe(0);
	});

	test("moves to the active Space on activation, the recorded launch behaviour", () => {
		expect(behavior & MOVE_TO_ACTIVE_SPACE).toBe(MOVE_TO_ACTIVE_SPACE);
	});

	test("the control: the shipped 257 fails the auxiliary check", () => {
		expect(257 & FULL_SCREEN_AUXILIARY).toBe(FULL_SCREEN_AUXILIARY);
	});
});

describe("the untracked window's failure boundary", () => {
	/**
	 * The native calls cannot be faked without AppKit, so the ordering is checked against the source
	 * and the sends themselves against `window-cleanup.test.ts`. A GUI failure is the only thing that
	 * can prove AppKit honours them end to end.
	 */
	test("every post-creation step, including the raise, is inside the cleanup boundary", () => {
		const source = readFileSync(join(import.meta.dir, "window-create.ts"), "utf8");
		const boundary = source.indexOf("withWindowCleanup(win, () => {");
		expect(boundary).toBeGreaterThan(0);
		expect(source.indexOf("installWindowMediaCapture(web, microphone)")).toBeGreaterThan(
			boundary,
		);
		expect(source.indexOf("raiseWindow(options.activate")).toBeGreaterThan(boundary);
		expect(source.indexOf("installContentWorldBridge(web, url)")).toBeGreaterThan(boundary);
		expect(source.indexOf("shim_webview_load(web")).toBeGreaterThan(boundary);
	});

	/**
	 * The one order that is visible: the bar must have its menus before the window shows, and the
	 * navigation must be issued before the launch work it can overlap. The finish is a no-op once
	 * `start()` has done it, so this order holds on both paths.
	 */
	test("the navigation, then the launch finish, then the raise", () => {
		const source = readFileSync(join(import.meta.dir, "window-create.ts"), "utf8");
		const load = source.indexOf("shim_webview_load(web");
		const finish = source.indexOf("beforeShow?.()");
		const raise = source.indexOf("raiseWindow(options.activate");
		expect(load).toBeGreaterThan(0);
		expect(finish).toBeGreaterThan(load);
		expect(raise).toBeGreaterThan(finish);
	});
});
