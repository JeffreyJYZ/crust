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
import { dlopen, FFIType } from "bun:ffi";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { windowsShimSymbols } from "./ffi.ts";
import {
	loadShim,
	shimLibraryName,
	shimOpen,
	type ShimLibrary,
	windowsCompileCommand,
	windowsDefFile,
} from "./shim-loader.ts";

/** `bun:ffi` returns close() on the raw dlopen result; ShimLibrary omits it. */
type LoadedLibrary = ShimLibrary & { close?: () => void };

function isLocked(error: unknown): boolean {
	const code = error instanceof Error && "code" in error ? error.code : undefined;
	return code === "EPERM" || code === "EBUSY";
}

/**
 * The exact names `shimOpen` binds. The fixture's C source and the `.def` both
 * come from this list, so a new loader symbol cannot silently leave the fixture
 * one export short. Exports are proven by dlopen, not by reading PE bytes.
 */
const BOUND = Object.keys(windowsShimSymbols);
const PROBE = "shim_probe";

/**
 * Unload first, then remove. Windows can hold the file a beat past close(), so
 * retry briefly; if it still refuses, leave the throwaway temp dir behind. A
 * leaked folder on a runner is acceptable, a red gate over cleanup is not.
 * Other platforms remove immediately and let a real failure surface.
 */
function cleanup(root: string, ...libraries: (LoadedLibrary | undefined)[]): void {
	for (const library of libraries) {
		try {
			library?.close?.();
		} catch {
			// A failed unload must not replace the test's verdict with a cleanup error.
		}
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

// Probing must RUN the tool. `Bun.which` alone finds Windows app aliases and
// broken shims that cannot start, which earlier read as `exitCode === null`
// with empty stderr. `cl` has no `--version`: `/Bv` is its version report, and
// it always ends with D8003 (no source filename), so exit 2 still proves the
// compiler ran. `clang --version` exits 0. Keep the resolved path: the compile
// must launch the exact binary the probe ran, not a bare name Windows may
// resolve to a different shim. Runtime details go to the log; the skip name
// stays static so check-skips can allowlist it exactly (no wildcards there).
interface DriverProbe {
	driver?: "cl" | "clang";
	path?: string;
	dead: string[];
	details: string[];
}

function probeDriver(): DriverProbe {
	const dead: string[] = [];
	const details: string[] = [];
	for (const name of ["cl", "clang"] as const) {
		const path = Bun.which(name);
		if (path === null || path === undefined) continue;
		const args = name === "cl" ? ["/Bv"] : ["--version"];
		const result = Bun.spawnSync([path, ...args], { stdout: "pipe", stderr: "pipe" });
		const output = `${result.stdout.toString()}\n${result.stderr.toString()}`.trim();
		const ran =
			name === "cl"
				? result.exitCode !== null &&
					output.includes("Microsoft (R) C/C++ Optimizing Compiler Version")
				: result.exitCode === 0 && output !== "";
		if (ran) return { driver: name, path, dead, details };
		dead.push(name);
		details.push(`${name}: exit ${String(result.exitCode)}, output ${JSON.stringify(output)}`);
	}
	return { dead, details };
}

const DRIVER_PROBE = probeDriver();
if (DRIVER_PROBE.details.length > 0)
	console.warn(`crust: shim compiler probe failed — ${DRIVER_PROBE.details.join("; ")}`);
const driver = DRIVER_PROBE.driver;
// Only a platform fact may skip. A missing compiler on Windows is a broken
// runner after msvc-dev-cmd, so the test fails by name instead of passing.
const skipReason =
	process.platform !== "win32" ? "not Windows — a PE cannot be dlopened here" : undefined;
const PE_TEST =
	"a real DLL beside the exe loads through dlopen" +
	(skipReason === undefined ? "" : ` — skipped: ${skipReason}`);

test.skipIf(skipReason !== undefined)(PE_TEST, () => {
	if (driver === undefined)
		throw new Error(
			`crust: no runnable compiler for the Windows shim proof — cl and clang both failed the compiler probe (${DRIVER_PROBE.details.join("; ")})`,
		);
	const root = mkdtempSync(join(tmpdir(), "crust-winshim-"));
	let opened: LoadedLibrary | undefined;
	let proof: (LoadedLibrary & { symbols: { shim_probe(): number } }) | undefined;
	try {
		const name = shimLibraryName(process.arch);
		const dll = join(root, name);
		const source = join(root, "probe.c");
		const def = join(root, "shim.def");
		// One stub per bound symbol plus the probe value. Both lists come from
		// the map shimOpen uses, so the fixture cannot drift from what loads it.
		const stubs = BOUND.map((item) => `int ${item}(void) { return 0; }\n`).join("");
		writeFileSync(source, `${stubs}int ${PROBE}(void) { return 42; }\n`);
		writeFileSync(def, windowsDefFile([...BOUND, PROBE]));
		// The shipping flags verbatim, with the def it actually links. argv[0]
		// is the path the probe proved runnable: a bare Windows name can resolve
		// to a different shim than `Bun.which` returned.
		const command = windowsCompileCommand(dll, source, def, driver ?? "cl");
		const resolved = DRIVER_PROBE.path;
		if (resolved !== undefined) command[0] = resolved;
		const built = Bun.spawnSync(command, { stdout: "ignore", stderr: "pipe" });
		if (built.exitCode === null)
			throw new Error(`${command[0]} could not start: ${built.stderr.toString()}`);
		expect(built.exitCode).toBe(0);
		// Bun's own resolver is the export check: a missing shim_* name throws
		// with that name, the same signal production's loader sees.
		proof = dlopen(dll, {
			...windowsShimSymbols,
			[PROBE]: { args: [], returns: FFIType.i32 },
		}) as unknown as LoadedLibrary & { symbols: { shim_probe(): number } };
		expect(proof.symbols.shim_probe()).toBe(42);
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
	} finally {
		cleanup(root, opened, proof);
	}
});
