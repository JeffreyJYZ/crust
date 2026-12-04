/**
 * The first-click fix, in the two places it can be proved without a window: the C source says the
 * IMP is replaced rather than shadowed, and the runtime says the installed method answers 1 on the
 * webview class and on a class that had no such method at all.
 *
 * A non-key window swallows the first click. macOS refuses activation for a process LaunchServices
 * did not start, so the click that would make the window key is the one the user loses. The fix is
 * `acceptsFirstMouse:` returning 1; this is the evidence, not a claim that a click "happened".
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { shim } from "./index.ts";
import { cls, S } from "./objc.ts";

const read = (path: string): string =>
	readFileSync(join(import.meta.dir, path), "utf8");

describe("the shim installs acceptsFirstMouse:", () => {
	test("the C replaces an existing IMP and adds one only when it is missing", () => {
		const c = read("shim/webview.c");
		expect(c).toContain("shim_install_accepts_first_mouse");
		expect(c).toContain("acceptsFirstMouse:");
		// WKWebView already implements the selector, so a category or class_addMethod would
		// either fail or leave the old 0 in place; the existing method is swapped.
		expect(c).toContain("method_setImplementation");
		expect(c).toContain("class_addMethod");
	});

	test("both creation paths install it: the page webview and the surface webview", () => {
		expect(read("window-create.ts")).toContain("shim_install_accepts_first_mouse");
		expect(read("browser-ports.ts")).toContain("shim_install_accepts_first_mouse");
	});
});

describe("the installed method answers 1", () => {
	test("a nil class is refused, not crashed", () => {
		expect(Number(shim().symbols.shim_install_accepts_first_mouse(0) ?? -1)).toBe(0);
		expect(Number(shim().symbols.shim_accepts_first_mouse(0) ?? -1)).toBe(0);
	});

	test("the webview class answers 1, and so does a class with no such method", () => {
		const symbols = shim().symbols;
		expect(Number(symbols.shim_install_accepts_first_mouse(cls("WKWebView")) ?? 0)).toBe(1);
		// NSObject has no acceptsFirstMouse:, so this is the class_addMethod arm.
		expect(Number(symbols.shim_install_accepts_first_mouse(cls("NSObject")) ?? 0)).toBe(1);
	});

	test("a real WKWebView reads back 1, with no window and no activation", () => {
		const symbols = shim().symbols;
		const configuration = Number(symbols.shim_webview_configuration() ?? 0);
		expect(configuration).toBeGreaterThan(0);
		const web = Number(symbols.shim_webview_new(configuration, 0, 0) ?? 0);
		expect(web).toBeGreaterThan(0);
		expect(String(symbols.shim_class_name(web) ?? "")).toBe("WKWebView");
		expect(Number(symbols.shim_accepts_first_mouse(web) ?? -1)).toBe(1);
		S.v0(web, "release");
		S.v0(configuration, "release");
	});
});