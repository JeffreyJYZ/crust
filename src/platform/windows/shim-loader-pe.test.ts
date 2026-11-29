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
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
 * The exact names `shimOpen` binds. The fixture's C source and the export
 * assertion both come from this list, so a new loader symbol cannot silently
 * leave the fixture one export short.
 */
const BOUND = Object.keys(windowsShimSymbols);
const PROBE = "shim_probe";

/**
 * Export names straight from the PE, so the fixture can be checked before any
 * dlopen. A missing export then reads as a fixture defect, not a loader bug.
 */
function peExports(path: string): Set<string> {
	const bytes = readFileSync(path);
	const u16 = (at: number): number => bytes.readUInt16LE(at);
	const u32 = (at: number): number => bytes.readUInt32LE(at);
	const pe = u32(0x3c);
	if (bytes.toString("ascii", pe, pe + 4) !== "PE\0\0") throw new Error("fixture is not a PE");
	// COFF starts after the 4-byte "PE\0\0" signature: sections at +6, optional size at +20.
	const sections = u16(pe + 6);
	const optional = pe + 24;
	const optionalSize = u16(pe + 20);
	const directory = u16(optional) === 0x20b ? optional + 112 : optional + 96;
	const exportRva = u32(directory);
	if (exportRva === 0) throw new Error("fixture has no export directory");
	const sectionTable = optional + optionalSize;
	const fileOffset = (rva: number): number => {
		for (let index = 0; index < sections; index++) {
			const header = sectionTable + index * 40;
			const start = u32(header + 12);
			const end = start + Math.max(u32(header + 8), u32(header + 16));
			if (rva >= start && rva < end) return u32(header + 20) + (rva - start);
		}
		throw new Error(`fixture has an unmapped export RVA ${rva}`);
	};
	const exports = fileOffset(exportRva);
	const count = u32(exports + 24);
	const nameTable = u32(exports + 32);
	const names = new Set<string>();
	for (let index = 0; index < count; index++) {
		const at = fileOffset(u32(nameTable + index * 4));
		let end = at;
		while (end < bytes.length && bytes[end] !== 0) end++;
		names.add(bytes.toString("ascii", at, end));
	}
	return names;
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

// Probing must RUN the tool. `Bun.which` alone finds Windows app aliases and
// broken shims that cannot start, which earlier read as `exitCode === null`
// with empty stderr. Only a clean `--version` makes a candidate a driver.
// Runtime details go to the log; the skip name stays static so check-skips can
// allowlist it exactly (no wildcards in that file).
function probeDriver(): { driver?: "cl" | "clang"; dead: string[]; details: string[] } {
	const dead: string[] = [];
	const details: string[] = [];
	for (const name of ["cl", "clang"] as const) {
		const path = Bun.which(name);
		if (path === null || path === undefined) continue;
		const result = Bun.spawnSync([path, "--version"], { stdout: "pipe", stderr: "pipe" });
		const stdout = result.stdout.toString().trim();
		if (result.exitCode === 0 && stdout !== "") return { driver: name, dead, details };
		dead.push(name);
		details.push(
			`${name}: exit ${String(result.exitCode)}, stderr ${JSON.stringify(result.stderr.toString().trim())}`,
		);
	}
	return { dead, details };
}

const DRIVER_PROBE = probeDriver();
if (DRIVER_PROBE.details.length > 0)
	console.warn(`crust: shim compiler probe failed — ${DRIVER_PROBE.details.join("; ")}`);
const driver = DRIVER_PROBE.driver;
const skipReason =
	process.platform !== "win32"
		? "not Windows — a PE cannot be dlopened here"
		: driver === undefined
			? DRIVER_PROBE.dead.length === 0
				? "neither cl nor clang is on PATH"
				: `${DRIVER_PROBE.dead.join(" and ")} found but could not run --version`
			: undefined;
const PE_TEST =
	"a real DLL beside the exe loads through dlopen" +
	(skipReason === undefined ? "" : ` — skipped: ${skipReason}`);

test.skipIf(skipReason !== undefined)(PE_TEST, () => {
	const root = mkdtempSync(join(tmpdir(), "crust-winshim-"));
	let opened: LoadedLibrary | undefined;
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
		// The shipping invocation verbatim, with the def it actually links.
		const command = windowsCompileCommand(dll, source, def, driver ?? "cl");
		const built = Bun.spawnSync(command, { stdout: "ignore", stderr: "pipe" });
		if (built.exitCode === null)
			throw new Error(`${command[0]} could not start: ${built.stderr.toString()}`);
		expect(built.exitCode).toBe(0);
		const exported = peExports(dll);
		expect([...BOUND, PROBE].filter((item) => !exported.has(item))).toEqual([]);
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
});
