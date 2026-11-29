/**
 * Cache and fetch behaviour, proven offline with an injected fetcher: hit does not
 * fetch, a miss fetches once and writes, and every bad answer falls back without
 * failing the build.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { NativeFetchError } from "./native-cache.ts";
import { nativeCacheMetaPath, nativeCachePath } from "./native.ts";
import { asset, BYTES, fixture, NAME, TAG } from "./native-test-fixture.ts";

describe("native cache", () => {
	test("cache hit does not fetch", async () => {
		const f = fixture();
		try {
			mkdirSync(f.cacheDir, { recursive: true, mode: 0o700 });
			writeFileSync(nativeCachePath(TAG, NAME, f.cacheRoot), BYTES);
			writeFileSync(
				nativeCacheMetaPath(TAG, NAME, f.cacheRoot),
				JSON.stringify({ size: BYTES.byteLength, tag: TAG }),
			);
			let calls = 0;
			const result = await f.resolve(() => {
				calls++;
				throw new Error("must not fetch");
			});
			expect(calls).toBe(0);
			expect(result.source).toBe("cached");
			expect(result.summary).toBe("native: cached");
			expect(result.path).toBe(nativeCachePath(TAG, NAME, f.cacheRoot));
		} finally {
			f.cleanup();
		}
	});

	test("missing cache fetches exactly once and writes the cache", async () => {
		const f = fixture();
		try {
			let calls = 0;
			const result = await f.resolve(async () => {
				calls++;
				return asset();
			});
			expect(calls).toBe(1);
			expect(result.source).toBe("fetched");
			expect(result.summary).toBe(`native: fetched ${TAG} (darwin-arm64)`);
			expect(new Uint8Array(readFileSync(result.path!))).toEqual(BYTES);
			const meta = JSON.parse(
				readFileSync(nativeCacheMetaPath(TAG, NAME, f.cacheRoot), "utf8"),
			);
			expect(meta.size).toBe(BYTES.byteLength);
			expect(statSync(f.cacheDir).mode & 0o077).toBe(0);
		} finally {
			f.cleanup();
		}
	});

	test("a stale cache size triggers a fresh fetch", async () => {
		const f = fixture();
		try {
			mkdirSync(f.cacheDir, { recursive: true, mode: 0o700 });
			writeFileSync(nativeCachePath(TAG, NAME, f.cacheRoot), BYTES);
			writeFileSync(
				nativeCacheMetaPath(TAG, NAME, f.cacheRoot),
				JSON.stringify({ size: BYTES.byteLength + 1, tag: TAG }),
			);
			let calls = 0;
			const result = await f.resolve(async () => {
				calls++;
				return asset();
			});
			expect(calls).toBe(1);
			expect(result.source).toBe("fetched");
		} finally {
			f.cleanup();
		}
	});
});

describe("fetch failures fall back", () => {
	test("a 404 does not fail the build", async () => {
		const f = fixture();
		try {
			const lines: string[] = [];
			const result = await f.resolve(
				async () => {
					throw new NativeFetchError(`release ${TAG} lookup answered HTTP 404`);
				},
				(line) => lines.push(line),
			);
			expect(result.source).toBe("none");
			expect(result.summary).toBe("native: compiled at launch (no artefact)");
			expect(lines).toHaveLength(1);
			expect(lines[0]).toContain("HTTP 404");
		} finally {
			f.cleanup();
		}
	});

	test("a wrong-size download is rejected and not cached", async () => {
		const f = fixture();
		try {
			const lines: string[] = [];
			const result = await f.resolve(
				async () => asset(BYTES.byteLength + 1),
				(line) => lines.push(line),
			);
			expect(result.source).toBe("none");
			expect(lines[0]).toContain("release says");
			expect(() => statSync(nativeCachePath(TAG, NAME, f.cacheRoot))).toThrow();
		} finally {
			f.cleanup();
		}
	});

	test("a digest mismatch is rejected and not cached", async () => {
		const f = fixture();
		try {
			const lines: string[] = [];
			const result = await f.resolve(
				async () => asset(BYTES.byteLength, `sha256:${"0".repeat(64)}`),
				(line) => lines.push(line),
			);
			expect(result.source).toBe("none");
			expect(lines[0]).toContain("digest");
			expect(() => statSync(nativeCachePath(TAG, NAME, f.cacheRoot))).toThrow();
		} finally {
			f.cleanup();
		}
	});
});
