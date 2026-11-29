/**
 * Both branches of `verify:package` must be observable. The compiled branch uses the
 * shipped shim C source; the bundled branch uses a clang-built dylib in a fake unpacked
 * package. Neither reads the working tree's compiled binary or the loader lane.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Check, Stage } from "../context.ts";
import { checkNative } from "./native.ts";

function stage(pkgRoot: string, listing: string[]): { stage: Stage; failures: string[] } {
	const failures: string[] = [];
	const check: Check = (what, ok, gap = "") => {
		if (!ok) failures.push(`${what}: ${gap}`);
	};
	return {
		failures,
		stage: {
			check,
			pkgRoot,
			listing: new Set(listing),
			shipped: (path) => listing.includes(path),
			manifest: {},
			checkout: {},
		},
	};
}

describe("verify-package native phase", () => {
	test("no dylib in the package compiles the shipped source with TinyCC", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-verify-compiled-"));
		try {
			const repo = resolve(import.meta.dir, "../../..");
			const probe = stage(repo, []);
			const path = await checkNative(probe.stage, dir);
			expect(path).toBe("compiled");
			expect(probe.failures).toEqual([]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a dylib in the package is loaded and answers", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-verify-bundled-"));
		try {
			const name = "libcrust-shim-darwin-arm64.dylib";
			const path = join(dir, "native", name);
			mkdirSync(join(dir, "native"), { recursive: true });
			const c = join(dir, "stub.c");
			writeFileSync(
				c,
				`void *shim_cls(const char *n) { (void)n; return (void *)1; }\n` +
					`const char *shim_name_of_class(void *p) { (void)p; return "NSString"; }\n`,
			);
			const clang = Bun.spawnSync(["clang", "-dynamiclib", "-O2", "-x", "c", c, "-o", path]);
			expect(clang.exitCode).toBe(0);
			const probe = stage(dir, [`native/${name}`]);
			const taken = await checkNative(probe.stage, dir);
			expect(taken).toBe("bundled");
			expect(probe.failures).toEqual([]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("a shipped dylib that cannot load is a failure, not a silent fallback", async () => {
		const dir = mkdtempSync(join(tmpdir(), "crust-verify-broken-"));
		try {
			const name = "libcrust-shim-darwin-arm64.dylib";
			mkdirSync(join(dir, "native"), { recursive: true });
			writeFileSync(join(dir, "native", name), "not a Mach-O");
			const probe = stage(dir, [`native/${name}`]);
			expect(await checkNative(probe.stage, dir)).toBe("bundled");
			expect(probe.failures).toHaveLength(1);
			expect(probe.failures[0]).toContain("dlopens");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
