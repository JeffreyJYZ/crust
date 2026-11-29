/**
 * Resolution order and pin semantics: the developer's dist/native artefact wins,
 * and a `link:` checkout never reaches the network or another build's cache.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseCrustPin } from "./native-pin.ts";
import { asset, fixture, NAME, TAG } from "./native-test-fixture.ts";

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
