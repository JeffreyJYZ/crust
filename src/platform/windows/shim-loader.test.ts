/**
 * The Windows lookup contract, without a PE: order, loud failure on a
 * present-but-broken file, and the unchanged TinyCC path when nothing exists.
 * Every dependency is injected, so this suite runs on macOS as well as Windows.
 * The one test that needs a real PE is skipped off Windows.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { WindowsShim } from "./backend.ts";
import { windowsShimSymbols } from "./ffi.ts";
import {
	loadShim,
	shimLibraryName,
	type ShimLibrary,
	type ShimLoadDeps,
	windowsCompileCommand,
} from "./shim-loader.ts";

// Built with node:path, the same way the loader builds its candidates. A literal
// with "/" passes on macOS and fails on Windows, where join emits "\".
const WINDOWS_X64 = shimLibraryName("x64");
const EXE = join("C:", "Program Files", "Demo", "crust-app.exe");
const CWD = join("C:", "work", "demo");
const BESIDE = join(dirname(EXE), WINDOWS_X64);
const DIST = join(CWD, "dist", "native", WINDOWS_X64);
const TABLE = {} as WindowsShim;
const STUB: ShimLibrary = { symbols: TABLE };

interface Recorder {
	deps: ShimLoadDeps;
	calls: string[];
}

/** A loader whose decisions are all observable and which never touches disk. */
function fake(exists: (path: string) => boolean, open?: (path: string) => ShimLibrary): Recorder {
	const calls: string[] = [];
	const deps: ShimLoadDeps = {
		compile: () => {
			calls.push("compile");
			return STUB;
		},
		execPath: EXE,
		arch: "x64",
		cwd: CWD,
		exists: (path) => {
			calls.push(`exists ${path}`);
			return exists(path);
		},
		open: (path) => {
			calls.push(`open ${path}`);
			return open ? open(path) : STUB;
		},
	};
	return { deps, calls };
}

describe("artefact naming and build command", () => {
	test("name comes from Bun's arch token; no other arch has a prebuilt", () => {
		expect(shimLibraryName("x64")).toBe("crust-shim-windows-x64.dll");
		expect(shimLibraryName("arm64")).toBe("crust-shim-windows-arm64.dll");
		expect(() => shimLibraryName("ia32")).toThrow(/no prebuilt Windows shim/);
	});

	test("the DLL is built from one source with symbols exported and kernel32 linked", () => {
		const command = windowsCompileCommand("crust-shim-windows-x64.dll", "shim.c");
		expect(command).toEqual([
			"clang",
			"-shared",
			"-O2",
			"-std=c11",
			"-Wl,--export-all-symbols",
			"-o",
			"crust-shim-windows-x64.dll",
			"shim.c",
			"-lkernel32",
		]);
	});

	test("prebuilt and TinyCC share one symbol map", () => {
		expect(windowsShimSymbols).toHaveProperty("shim_win32_ready");
		expect(windowsShimSymbols).toHaveProperty("shim_com_init");
		expect(windowsShimSymbols).toHaveProperty("shim_window_new");
	});
});

describe("lookup order", () => {
	test("beside the executable is probed before dist/native", () => {
		const recorder = fake(() => true);
		loadShim(recorder.deps);
		expect(recorder.calls).toEqual([`exists ${BESIDE}`, `open ${BESIDE}`]);
	});

	test("beside-executable wins and is never followed by a compile", () => {
		const result = loadShim(fake(() => true).deps);
		expect(result.origin).toBe("beside-executable");
		expect(result.path).toBe(BESIDE);
		expect(result.symbols).toBe(TABLE);
		expect(result.handle).toBeUndefined();
	});

	test("dist/native is used when no DLL sits beside the exe", () => {
		const recorder = fake((path) => path === DIST);
		const result = loadShim(recorder.deps);
		expect(result.origin).toBe("dist-native");
		expect(result.path).toBe(DIST);
		expect(recorder.calls).toEqual([`exists ${BESIDE}`, `exists ${DIST}`, `open ${DIST}`]);
	});

	test("no DLL anywhere takes the TinyCC path", () => {
		const recorder = fake(() => false);
		const result = loadShim(recorder.deps);
		expect(result.origin).toBe("tcc");
		expect(result.path).toBeUndefined();
		expect(result.symbols).toBe(TABLE);
		expect(recorder.calls).toEqual([`exists ${BESIDE}`, `exists ${DIST}`, "compile"]);
	});

	test("a debug line is emitted at most once, on the winning branch", () => {
		const lines: string[] = [];
		loadShim({ ...fake(() => true).deps, debug: (line) => lines.push(line) });
		expect(lines).toEqual([`crust: loaded shim ${BESIDE}`]);
	});
});

describe("loud failure on a present artefact", () => {
	test("broken beside-executable DLL names its path and never compiles", () => {
		const recorder = fake(
			() => true,
			() => {
				throw new Error("bad image");
			},
		);
		expect(() => loadShim(recorder.deps)).toThrow(BESIDE);
		expect(() => loadShim(recorder.deps)).toThrow(/bad image/);
		expect(recorder.calls).not.toContain("compile");
	});

	test("broken dist DLL throws instead of falling back", () => {
		const recorder = fake(
			(path) => path === DIST,
			() => {
				throw new Error("missing symbol");
			},
		);
		expect(() => loadShim(recorder.deps)).toThrow(DIST);
		expect(recorder.calls).not.toContain("compile");
	});

	test("the handle survives the lookup so the library outlives the call", () => {
		const held = { symbols: TABLE, handle: { keep: true } };
		const result = loadShim(
			fake(
				() => true,
				() => held,
			).deps,
		);
		expect(result.handle).toBe(held.handle);
	});
});

const clang = Bun.spawnSync(["clang", "--version"], { stdout: "ignore", stderr: "ignore" });

test.skipIf(process.platform !== "win32" || clang.exitCode !== 0)(
	"a real DLL beside the exe loads through dlopen",
	() => {
		const root = mkdtempSync(join(tmpdir(), "crust-winshim-"));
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
			});
			expect(result.origin).toBe("beside-executable");
			const probe = (result.symbols as unknown as { shim_probe: () => number }).shim_probe;
			expect(probe()).toBe(42);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	},
);
