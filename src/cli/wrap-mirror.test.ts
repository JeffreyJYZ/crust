/**
 * Where a mirrored path lands, pinned against the crash `crust wrap --offline
 * https://neal.fun/battle-draw` raised: the entry page created `public/site/battle-draw/`, then an
 * asset whose own path was `/battle-draw` tried to open that directory as a file and failed `EISDIR`.
 */

import { describe, expect, test } from "bun:test";

import { mirrorPath } from "./wrap-paths.ts";

describe("mirrorPath", () => {
	test("mirrors a file at its own path", () => {
		expect(mirrorPath("/_nuxt/14fab13.js")).toBe("_nuxt/14fab13.js");
		expect(mirrorPath("/app.js")).toBe("app.js");
	});

	test("mirrors an extensionless path as that directory's index", () => {
		expect(mirrorPath("/battle-draw")).toBe("battle-draw/index.html");
	});

	test("mirrors a trailing slash as that directory's index", () => {
		expect(mirrorPath("/battle-draw/")).toBe("battle-draw/index.html");
	});

	test("refuses the root, traversal and a backslash", () => {
		expect(mirrorPath("/")).toBeUndefined();
		expect(mirrorPath("/a/../b")).toBeUndefined();
		expect(mirrorPath("/a%5Cb")).toBeUndefined();
	});
});
