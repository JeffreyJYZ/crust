/**
 * Three-step lookup for the Linux shim: a library beside the flat executable, a built artefact in
 * the checkout's `dist/native/`, then TinyCC through `cc()`. A candidate that exists but fails to
 * load is a hard error naming its path — a broken shipped artefact must not silently turn into a
 * compile, because the tree can be green while the artefact is broken (the `0.2.14` lesson).
 *
 * Everything here is injectable so the order and the loud failure are provable on macOS, where
 * no ELF can be loaded. The only real loader is the default `open` below.
 */
import { dlopen } from "bun:ffi";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { LinuxProofShim, LinuxShim } from "./shim-ffi.ts";
import { shimSymbols } from "./shim-symbols.ts";

/** The symbol table both a prebuilt library and a TinyCC build must supply. */
export type LinuxShimTable = LinuxShim & LinuxProofShim;

/** What `cc()` and `dlopen()` hand back. Their `symbols` is not an enumerable own property. */
export interface NativeShimLibrary {
	symbols: LinuxShimTable;
}

/**
 * A loaded library and its table. The handle is carried through to the caller, which keeps it for
 * the process lifetime: the original `cc()` path held the whole library object for that reason.
 */
export interface ShimLibrary extends NativeShimLibrary {
	handle?: unknown;
}

/** Where the winning table came from, for a doctor or a test to report. */
export type ShimOrigin = "beside-executable" | "dist-native" | "tcc";

export interface ShimLoadDeps {
	/** The last resort: compile the assembled source with TinyCC. Supplied by `shim-ffi.ts`. */
	compile: () => NativeShimLibrary;
	execPath?: string;
	arch?: string;
	exists?: (path: string) => boolean;
	open?: (path: string) => NativeShimLibrary;
	/** At most one line per lookup; silent by default. */
	debug?: (line: string) => void;
}

export interface ShimLoadResult extends ShimLibrary {
	origin: ShimOrigin;
	path?: string;
}

/** Artefact names are Bun's `process.arch` tokens; there is no prebuilt name for any other arch. */
export function shimLibraryName(arch: string = process.arch): string {
	if (arch !== "arm64" && arch !== "x64")
		throw new Error(`crust: no prebuilt Linux shim for architecture ${arch}`);
	return `libcrust-shim-linux-${arch}.so`;
}

/**
 * The external equivalent of today's `cc({ source, symbols: shimSymbols })`.
 *
 * `cc()` is given no `flags` and no `library`: TinyCC emits a shared object in memory and links
 * nothing beyond libc, which is why a machine needs `libc6-dev` for the `libc.so` linker script.
 * The shim carries no `#include` and resolves every GTK and WebKit entry point with `dlopen`/`dlsym`
 * at runtime, so there are no `-I` paths, no `-l` flags and no pkg-config flags to pass. The
 * contract's "GTK/WebKit pkg-config flags" describe a linked shim; this one is deliberately not.
 */
export function linuxCompileCommand(name: string, source: string): string[] {
	return ["cc", "-shared", "-fPIC", "-O2", "-o", name, source];
}

/** Try each candidate in order; a present candidate that fails to open stops the lookup. */
export function loadShim(deps: ShimLoadDeps): ShimLoadResult {
	const name = shimLibraryName(deps.arch ?? process.arch);
	const exists = deps.exists ?? existsSync;
	const open =
		deps.open ?? ((path: string) => dlopen(path, shimSymbols) as unknown as NativeShimLibrary);
	const candidates = [
		{
			origin: "beside-executable" as const,
			path: join(dirname(deps.execPath ?? process.execPath), name),
		},
		{ origin: "dist-native" as const, path: join("dist", "native", name) },
	] as const;

	for (const candidate of candidates) {
		if (!exists(candidate.path)) continue;
		let library: NativeShimLibrary;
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
		// Copy the two fields explicitly. Spreading a bun:ffi library drops `symbols`: it is not an
		// enumerable own key, and the resulting undefined table broke every GTK command in CI.
		return {
			symbols: library.symbols,
			handle: library,
			origin: candidate.origin,
			path: candidate.path,
		};
	}

	deps.debug?.("crust: no prebuilt shim found; compiling with TinyCC");
	const compiled = deps.compile();
	return { symbols: compiled.symbols, handle: compiled, origin: "tcc" };
}
