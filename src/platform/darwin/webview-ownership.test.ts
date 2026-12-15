/**
 * The page webview is built with alloc/initWithFrame, so the caller owns +1. addSubview retains it;
 * without a release at that call site the reference outlives the window. These are source contracts
 * because the native sends need AppKit, but the order is the ownership proof and fails if moved.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const create = readFileSync(join(import.meta.dir, "window-create.ts"), "utf8");
const ports = readFileSync(join(import.meta.dir, "browser-ports.ts"), "utf8");
const c = readFileSync(join(import.meta.dir, "shim/webview.c"), "utf8");

describe("page webview ownership", () => {
	test("the C constructor returns an owned reference without releasing it", () => {
		const fn = c.slice(c.indexOf("obj_t shim_webview_new("), c.indexOf("// --- URL chain"));
		expect(fn).toContain('sel_registerName("alloc")');
		expect(fn).toContain('sel_registerName("initWithFrame:configuration:")');
		expect(fn).not.toContain("release");
	});

	test("the +1 is dropped after addSubview and before any later use of the pointer", () => {
		const add = create.indexOf('S.v1(content, "addSubview:", web)');
		const release = create.indexOf('S.v0(web, "release")');
		const pin = create.indexOf('S.vb1(web, "setTranslatesAutoresizingMaskIntoConstraints:", 0)');
		expect(add).toBeGreaterThan(0);
		expect(release).toBeGreaterThan(add);
		expect(release).toBeLessThan(pin);
		expect(create.indexOf('S.v0(web, "release")', release + 1)).toBe(-1);
	});

	test("the browser surface still pairs removeFromSuperview with its release", () => {
		const remove = ports.indexOf('S.v0(web, "removeFromSuperview")');
		const release = ports.indexOf('S.v0(web, "release")');
		expect(remove).toBeGreaterThan(0);
		expect(release).toBeGreaterThan(remove);
	});
});
