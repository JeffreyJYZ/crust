/**
 * `cstr` is reachable from page-supplied titles and URLs, so its buffer cache cannot grow without
 * bound. The size hook is read dynamically so the pre-fix module fails the assertion instead of
 * failing to load, which makes the before measurement a real test run.
 */
import { expect, test } from "bun:test";
import * as objc from "./objc.ts";

const api = objc as { cstrCacheSize?: () => number; CSTR_CACHE_LIMIT?: number };
const LIMIT = api.CSTR_CACHE_LIMIT ?? 256;

function cacheSize(): number {
	if (api.cstrCacheSize === undefined) throw new Error("cstrCacheSize is missing");
	return api.cstrCacheSize();
}

test("the cstr cache exposes its size", () => {
	expect(typeof api.cstrCacheSize).toBe("function");
});

test("a repeated string adds only one buffer", () => {
	const before = cacheSize();
	objc.cstr("repeated-title");
	objc.cstr("repeated-title");
	expect(cacheSize()).toBe(before + 1);
});

test("distinct page strings cannot grow the cache past its bound", () => {
	for (let i = 0; i < LIMIT + 64; i++) objc.cstr(`page-title-${i}`);
	expect(cacheSize()).toBeLessThanOrEqual(LIMIT);
});
