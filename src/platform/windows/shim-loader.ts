/**
 * Where a prebuilt Windows shim comes from, and the one place the TinyCC fallback
 * is decided. Contract: docs/plan/shim-dylib/00-contract.md.
 *
 * Lookup order: beside the executable (`dirname(process.execPath)`), then a built
 * artefact in the checkout (`dist/native`), then `cc()` exactly as today. A file
 * that exists is never skipped: a broken shipped DLL must fail loudly with its
 * path, not be masked by a fresh compile (the 0.2.14 lesson).
 *
 * The Win32 binding constraint survives the prebuilt build unchanged. The C unit
 * in `shim-source.ts` resolves every Win32 and WebView2 entry point through its
 * own `LoadLibraryA`/`GetProcAddress` pointers, because TinyCC's PE import thunk
 * for a DLL jumped to 0xFFFFFFFFFFFFFFFF on Windows x64 (2026-11-16). Compiling
 * that same unit ahead of time changes only *when* it is compiled, not *how* it
 * binds: the DLL still imports just those two kernel32 resolvers, so no called
 * entry point depends on a PE import thunk. Every dependency here is injectable
 * so the order and the loud failure are provable on macOS, where no PE loads.
 */
import { dlopen } from "bun:ffi";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { WindowsShim } from "./backend.ts";
import { windowsShimSymbols } from "./ffi.ts";

/** The symbol table a prebuilt DLL and a TinyCC build must both supply. */
export type WindowsShimTable = WindowsShim;

/**
 * A loaded library and its table. The handle is carried to the caller, which
 * keeps it for the process lifetime: the original `cc()` path held the whole
 * library object for that reason.
 */
export interface ShimLibrary {
	symbols: WindowsShimTable;
	handle?: unknown;
}

/** Where the winning table came from, for a doctor or a test to report. */
export type ShimOrigin = "beside-executable" | "dist-native" | "tcc";

export interface ShimLoadDeps {
	/** The last resort: compile the assembled source with TinyCC. Supplied by `ffi.ts`. */
	compile: () => ShimLibrary;
	execPath?: string;
	arch?: string;
	/** Repo root for the checkout artefact; defaults to `process.cwd()`. */
	cwd?: string;
	exists?: (path: string) => boolean;
	open?: (path: string) => ShimLibrary;
	/** At most one line per lookup; silent by default. */
	debug?: (line: string) => void;
}

export interface ShimLoadResult extends ShimLibrary {
	origin: ShimOrigin;
	path?: string;
}

/**
 * Artefact names are Bun's `process.arch` tokens. There is no prebuilt name for
 * any other architecture: those launches take TinyCC, which has no arch gate.
 */
export function shimLibraryName(arch: string = process.arch): string {
	if (arch !== "arm64" && arch !== "x64")
		throw new Error(`crust: no prebuilt Windows shim for architecture ${arch}`);
	return `crust-shim-windows-${arch}.dll`;
}

/**
 * MSVC exports nothing without a `.def`; TinyCC's `--export-all-symbols` has no
 * equal, and `-Wl,--export-all-symbols` is a GNU ld flag that Windows clang
 * silently ignores when it drives lld-link — the link then succeeds with zero
 * exports. The explicit list is the only portable way to name what `dlopen`
 * binds. Matches `scripts/build-native/plan.ts` verbatim.
 */
export function windowsDefFile(names: readonly string[]): string {
	return `EXPORTS\n${names.map((name) => `    ${name}`).join("\n")}\n`;
}

/** MSVC on a developer prompt, or clang where only that is on PATH. */
export type WindowsDriver = "cl" | "clang";

/**
 * The command that builds the prebuilt DLL from the same assembled unit
 * `shim-source.ts` feeds `cc()`. The default is CI's MSVC invocation, flag for
 * flag; `clang` is the same `.def`-based export list for runners with no
 * `msvc-dev-cmd`, where `/DEF:` is forwarded to the linker as `-Wl,/DEF:`.
 * A caller that omits `def` gets a library with no exports, so it is required.
 */
export function windowsCompileCommand(
	name: string,
	source: string,
	def: string,
	driver: WindowsDriver = "cl",
): string[] {
	if (driver === "cl")
		return [
			"cl",
			"/nologo",
			"/TC",
			"/LD",
			"/O2",
			"/D_CRT_SECURE_NO_WARNINGS",
			`/DEF:${def}`,
			`/Fe:${name}`,
			source,
		];
	return ["clang", "-shared", "-O2", "-std=c11", `-Wl,/DEF:${def}`, "-o", name, source];
}

/** Real filesystem check; the shipped path is the one `backend-default.ts` wires up. */
export function shimExists(path: string): boolean {
	return existsSync(path);
}

/** The real loader: `bun:ffi` against a PE file. Never reached in a macOS test. */
export function shimOpen(path: string): ShimLibrary {
	return dlopen(path, windowsShimSymbols) as unknown as ShimLibrary;
}

/** Try each candidate in order; a present candidate that fails to open stops the lookup. */
export function loadShim(deps: ShimLoadDeps): ShimLoadResult {
	const name = shimLibraryName(deps.arch ?? process.arch);
	const exists = deps.exists ?? shimExists;
	const open = deps.open ?? shimOpen;
	const root = deps.cwd ?? process.cwd();
	const candidates = [
		{
			origin: "beside-executable" as const,
			path: join(dirname(deps.execPath ?? process.execPath), name),
		},
		{ origin: "dist-native" as const, path: join(root, "dist", "native", name) },
	] as const;

	for (const candidate of candidates) {
		if (!exists(candidate.path)) continue;
		let library: ShimLibrary;
		try {
			library = open(candidate.path);
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			throw new Error(
				`crust: shim library ${candidate.path} exists but could not be loaded: ${detail}`,
				{ cause: error },
			);
		}
		deps.debug?.(`crust: loaded shim ${candidate.path}`);
		return { ...library, origin: candidate.origin, path: candidate.path };
	}

	// No DLL beside the .exe and none in dist/native. TinyCC is bundled inside
	// Bun, so `cc()` needs no compiler installed on the machine — this is the
	// path every release takes today, and it keeps working when a DLL is lost.
	deps.debug?.("crust: no prebuilt shim found; compiling with TinyCC");
	return { ...deps.compile(), origin: "tcc" };
}
