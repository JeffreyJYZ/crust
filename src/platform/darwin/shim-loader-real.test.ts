/**
 * The two cases a fake loader cannot prove: a real shared library binds the
 * symbol table through `dlopen`, and a missing symbol fails with its path.
 * Skipped when clang is absent; never required by the suite.
 */
import { expect, test } from "bun:test";
import { dlopen, FFIType } from "bun:ffi";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openShim } from "./shim-ffi.ts";
import { loadShim, shimName, shimOrigin, type ShimEnv } from "./shim-loader.ts";
import type { Shim } from "./shim-symbols.ts";

const clang = Bun.spawnSync(["clang", "--version"], { stdout: "ignore", stderr: "ignore" });

/** A trivial library, built with the platform's shared-object flag. */
function tinyLibrary(root: string, source: string, out: string): void {
	const file = join(root, "probe.c");
	writeFileSync(file, source);
	const flags = process.platform === "darwin" ? ["-dynamiclib"] : ["-shared", "-fPIC"];
	const built = Bun.spawnSync(["clang", ...flags, "-o", out, file], {
		stdout: "ignore",
		stderr: "pipe",
	});
	expect(built.exitCode).toBe(0);
}

test.skipIf(clang.exitCode !== 0)("a real dylib loads through dlopen at the bundle path", () => {
	const root = mkdtempSync(join(tmpdir(), "crust-shim-"));
	try {
		const frameworks = join(root, "Demo.app", "Contents", "Frameworks");
		mkdirSync(frameworks, { recursive: true });
		const dylib = join(frameworks, shimName(process.platform, process.arch));
		tinyLibrary(root, "int shim_probe(void) { return 42; }\n", dylib);
		const env: ShimEnv = {
			execPath: join(root, "Demo.app", "Contents", "MacOS", "demo"),
			platform: process.platform,
			arch: process.arch,
			cwd: join(root, "elsewhere"),
		};
		const result = loadShim(
			{
				exists: existsSync,
				open: (path) =>
					dlopen(path, {
						shim_probe: { args: [], returns: FFIType.i32 },
					}) as unknown as Shim,
				compile: () => {
					throw new Error("compile must not run for a shipped artefact");
				},
			},
			env,
		);
		expect(result.origin).toBe("bundle");
		expect(result.path).toBe(dylib);
		expect(shimOrigin()).toMatchObject({ kind: "bundle", path: dylib });
		expect(shimOrigin().bytes).toBeGreaterThan(0);
		const probe = (result.shim.symbols as unknown as { shim_probe: () => number }).shim_probe;
		expect(probe()).toBe(42);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test.skipIf(clang.exitCode !== 0)(
	"a real library missing a bound symbol throws naming its path",
	() => {
		const root = mkdtempSync(join(tmpdir(), "crust-shim-"));
		try {
			const native = join(root, "dist", "native");
			mkdirSync(native, { recursive: true });
			const library = join(native, shimName(process.platform, process.arch));
			tinyLibrary(root, "int unrelated(void) { return 1; }\n", library);
			const env: ShimEnv = {
				execPath: join(root, "MacOS", "demo"),
				platform: process.platform,
				arch: process.arch,
				cwd: root,
			};
			expect(() =>
				loadShim(
					{
						exists: existsSync,
						open: (path) =>
							openShim(path, { shim_probe: { args: [], returns: FFIType.i32 } }),
						compile: () => {
							throw new Error("compile must not run for a shipped artefact");
						},
					},
					env,
				),
			).toThrow(library);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	},
);
