/**
 * Resolution order and pin semantics: the developer's dist/native artefact wins,
 * and a `link:` checkout never reaches the network or another build's cache.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCrustPin } from "./native-pin.ts";
import { StaleNativeError, STALE_NATIVE_ENV } from "./native-stale.ts";
import { nativeCacheMetaPath, nativeCachePath } from "./native.ts";
import { asset, BYTES, fixture, NAME, TAG } from "./native-test-fixture.ts";

const OLD = new Date("2026-01-01T00:00:00Z");
const NEW = new Date("2026-02-01T00:00:00Z");

describe("resolution order", () => {
	test("dist/native wins over cache and fetch", async () => {
		const f = fixture();
		try {
			mkdirSync(join(f.outDir, "native"), { recursive: true });
			writeFileSync(join(f.outDir, "native", NAME), "developer build");
			let calls = 0;
			const result = await f.resolve(() => {
				calls++;
				throw new Error("must not fetch");
			});
			expect(result.source).toBe("dist");
			expect(result.summary).toBe("native: dist/native (developer override)");
			expect(calls).toBe(0);
		} finally {
			f.cleanup();
		}
	});

	test("a link: pin uses dist/native only and says so", async () => {
		const f = fixture("link:../crust");
		try {
			let calls = 0;
			const fetcher = async () => {
				calls++;
				return asset();
			};
			const none = await f.resolve(fetcher);
			expect(none.source).toBe("none");
			expect(none.summary).toContain("link: checkout, no release to fetch");
			mkdirSync(join(f.outDir, "native"), { recursive: true });
			writeFileSync(join(f.outDir, "native", NAME), "local");
			const dist = await f.resolve(fetcher);
			expect(dist.source).toBe("dist");
			expect(dist.summary).toContain("link: checkout");
			expect(calls).toBe(0);
		} finally {
			f.cleanup();
		}
	});
});

describe("pin parsing", () => {
	test("distinguishes a tag, a checkout and no pin", () => {
		expect(parseCrustPin(`github:JeffreyJYZ/crust#${TAG}`)).toEqual({ kind: "tag", tag: TAG });
		expect(parseCrustPin("link:../crust").kind).toBe("link");
		expect(parseCrustPin(undefined, "0.2.25")).toEqual({ kind: "cli", tag: "v0.2.25" });
	});
});

/** Put a fabricated artefact and source in place; no real dist/native is touched. */
function staleTree(f: ReturnType<typeof fixture>, sourceWhen: Date, artefactWhen: Date) {
	mkdirSync(join(f.outDir, "native"), { recursive: true });
	const dist = join(f.outDir, "native", NAME);
	writeFileSync(dist, "a prebuilt dylib");
	utimesSync(dist, artefactWhen, artefactWhen);
	const source = join(f.shimSourceDir, "50_app.c");
	writeFileSync(source, "// edited shim\n");
	utimesSync(source, sourceWhen, sourceWhen);
	return dist;
}

async function withAllowStale(fn: () => Promise<void>): Promise<void> {
	const previous = process.env[STALE_NATIVE_ENV];
	process.env[STALE_NATIVE_ENV] = "1";
	try {
		await fn();
	} finally {
		if (previous === undefined) delete process.env[STALE_NATIVE_ENV];
		else process.env[STALE_NATIVE_ENV] = previous;
	}
}

describe("stale native override", () => {
	test("a dist artefact older than its source refuses with the fix command", async () => {
		const f = fixture();
		try {
			const dist = staleTree(f, NEW, OLD);
			let thrown: unknown;
			try {
				await f.resolve(() => {
					throw new Error("must not fetch");
				});
			} catch (error) {
				thrown = error;
			}
			expect(thrown).toBeInstanceOf(StaleNativeError);
			expect((thrown as Error).message).toContain(dist);
			expect((thrown as Error).message).toContain("bun run build:native");
		} finally {
			f.cleanup();
		}
	});

	test("a freshly built dist artefact still wins", async () => {
		const f = fixture();
		try {
			staleTree(f, OLD, NEW);
			const result = await f.resolve(() => {
				throw new Error("must not fetch");
			});
			expect(result.source).toBe("dist");
		} finally {
			f.cleanup();
		}
	});

	test("a versioned cache entry is never refused, even with newer sources", async () => {
		const f = fixture();
		try {
			writeFileSync(join(f.shimSourceDir, "50_app.c"), "// moved on\n");
			utimesSync(join(f.shimSourceDir, "50_app.c"), NEW, NEW);
			mkdirSync(f.cacheDir, { recursive: true, mode: 0o700 });
			writeFileSync(nativeCachePath(TAG, NAME, f.cacheRoot), BYTES);
			writeFileSync(
				nativeCacheMetaPath(TAG, NAME, f.cacheRoot),
				JSON.stringify({ size: BYTES.byteLength, tag: TAG }),
			);
			const result = await f.resolve(() => {
				throw new Error("must not fetch");
			});
			expect(result.source).toBe("cached");
		} finally {
			f.cleanup();
		}
	});

	test("the env escape hatch warns once and proceeds", async () => {
		const f = fixture();
		try {
			staleTree(f, NEW, OLD);
			await withAllowStale(async () => {
				const lines: string[] = [];
				const result = await f.resolve(
					() => {
						throw new Error("must not fetch");
					},
					(line) => lines.push(line),
				);
				expect(result.source).toBe("dist");
				expect(lines.length).toBe(1);
				expect(lines[0]).toContain(STALE_NATIVE_ENV);
			});
		} finally {
			f.cleanup();
		}
	});
});
