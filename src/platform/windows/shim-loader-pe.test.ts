/**
 * The real-PE proof for the Windows shim lookup. Skipped off Windows: no PE can
 * be dlopened on macOS, and the injected-loader order and loud-failure tests
 * live in shim-loader.test.ts.
 *
 * Windows keeps a dlopened DLL mapped until close(). Remove the directory that
 * holds it only after unloading, and tolerate a stale lock rather than turning
 * a passing assertion red over cleanup.
 */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadShim, shimLibraryName, shimOpen, type ShimLibrary } from "./shim-loader.ts";

/** `bun:ffi` returns close() on the raw dlopen result; ShimLibrary omits it. */
type LoadedLibrary = ShimLibrary & { close?: () => void };

function isLocked(error: unknown): boolean {
	const code = error instanceof Error && "code" in error ? error.code : undefined;
	return code === "EPERM" || code === "EBUSY";
}

/**
 * Unload first, then remove. Windows can hold the file a beat past close(), so
 * retry briefly; if it still refuses, leave the throwaway temp dir behind. A
 * leaked folder on a runner is acceptable, a red gate over cleanup is not.
 * Other platforms remove immediately and let a real failure surface.
 */
function cleanup(root: string, library: LoadedLibrary | undefined): void {
	try {
		library?.close?.();
	} catch {
		// A failed unload must not replace the test's verdict with a cleanup error.
	}
	if (process.platform !== "win32") {
		rmSync(root, { recursive: true, force: true });
		return;
	}
	for (let attempt = 0; attempt < 5; attempt++) {
		try {
			rmSync(root, { recursive: true, force: true });
			return;
		} catch (error) {
			if (!isLocked(error)) throw error;
			if (attempt < 4) Bun.sleepSync(50);
		}
	}
}

const clang = Bun.spawnSync(["clang", "--version"], { stdout: "ignore", stderr: "ignore" });

test.skipIf(process.platform !== "win32" || clang.exitCode !== 0)(
	"a real DLL beside the exe loads through dlopen",
	() => {
		const root = mkdtempSync(join(tmpdir(), "crust-winshim-"));
		let opened: LoadedLibrary | undefined;
		try {
			const name = shimLibraryName(process.arch);
			const dll = join(root, name);
			const source = join(root, "probe.c");
			writeFileSync(source, "int shim_probe(void) { return 42; }\n");
			const built = Bun.spawnSync(
				["clang", "-shared", "-o", dll, source, "-Wl,--export-all-symbols"],
				{ stdout: "ignore", stderr: "pipe" },
			);
			expect(built.exitCode).toBe(0);
			const result = loadShim({
				compile: () => {
					throw new Error("compile must not run for a shipped DLL");
				},
				execPath: join(root, "crust-app.exe"),
				arch: process.arch,
				cwd: join(root, "elsewhere"),
				exists: existsSync,
				// Hold the original handle: close() belongs on it, not on loadShim's spread copy.
				open: (path) => {
					opened = shimOpen(path) as LoadedLibrary;
					return opened;
				},
			});
			expect(result.origin).toBe("beside-executable");
			const probe = (result.symbols as unknown as { shim_probe: () => number }).shim_probe;
			expect(probe()).toBe(42);
		} finally {
			cleanup(root, opened);
		}
	},
);
