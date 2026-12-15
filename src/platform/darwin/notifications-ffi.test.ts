/**
 * The JS-side cbuf path: a notification title and body are caller-supplied, so the cache must not
 * grow one buffer per historical string. C copies both strings inside the synchronous post call,
 * which is what makes evicting an old buffer safe.
 */
import { describe, expect, test } from "bun:test";
import { cbuf, cbufCacheSize, CBUF_CACHE_LIMIT } from "./notifications-ffi.ts";

describe("notification string buffers", () => {
	test("cbuf reuses a pointer for repeated text", () => {
		const first = cbuf("repeat-title");
		expect(first).toBeGreaterThan(0);
		expect(cbuf("repeat-title")).toBe(first);
	});

	test("cbuf stays bounded after many unique titles and bodies", () => {
		for (let i = 0; i < CBUF_CACHE_LIMIT + 40; i++) {
			cbuf(`unique-title-${i}`);
			cbuf(`unique-body-${i}`);
		}
		expect(cbufCacheSize()).toBe(CBUF_CACHE_LIMIT);
	});

	test("a repeated value still works after older buffers were evicted", () => {
		cbuf("still-here");
		for (let i = 0; i < CBUF_CACHE_LIMIT + 5; i++) cbuf(`filler-${i}`);
		const reencoded = cbuf("still-here");
		expect(reencoded).toBeGreaterThan(0);
		expect(cbuf("still-here")).toBe(reencoded);
		expect(cbufCacheSize()).toBe(CBUF_CACHE_LIMIT);
	});
});
