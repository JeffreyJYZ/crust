/**
 * The two ways to obtain a darwin `Shim`: bind a shipped library with `dlopen`,
 * or compile the shipped C source with TinyCC. Both take the same symbol table
 * from `shim-instance.ts`, so a prebuilt artefact and a fresh compile agree on every ABI.
 */
import { cc, dlopen } from "bun:ffi";
import { auditFlags, auditSource } from "./shim-audit.ts";
import type { Shim } from "./shim-symbols.ts";

type Symbols = Parameters<typeof cc>[0]["symbols"];

/**
 * The C sources and the writer that materialises them, resolved only when there is no shipped
 * library to `dlopen`. A compiled binary has no .c file at import.meta.dir, so the shim travels
 * as text; every launch that ships a dylib would otherwise read and parse all of it for nothing.
 */
function shimText(): string {
	return (require("./shim-source.ts") as typeof import("./shim-source.ts")).shimSource;
}

function materialise(name: string, source: string): string {
	const native = require("@/native-source.ts") as typeof import("@/native-source.ts");
	return native.materialiseNativeSource(name, source);
}

/** Compile the shipped C shim. `cc()` compiles C only, and a framework must be linked. */
export function compileShim(symbols: Symbols): Shim {
	/** The audited source goes to the shared private cache, whose name is a hash of its bytes, so a
	 * second launch reuses TinyCC's per-path cache and a planted /tmp file is never compiled. */
	function shimPath(): string {
		return materialise("crust-shim", auditSource(shimText()));
	}

	return cc({
		source: shimPath(),
		flags: [
			"-framework",
			"AppKit",
			"-framework",
			"Foundation",
			"-framework",
			"WebKit",
			"-framework",
			"CoreFoundation",
			...auditFlags(),
		],
		symbols,
	}) as unknown as Shim;
}

/**
 * The probe-only startup marks (#228): no shipped code calls them outside the perf
 * fixture, and a prebuilt shim fetched by tag predates them whenever main has moved
 * past that tag (v0.2.45's asset has none of the four). Binding them unconditionally
 * made `dlopen` refuse the whole library, so a built app died at `platform.start()`
 * after printing its bridge line and never opened a window. They are optional: a
 * library without them loads with stubs answering the gate-off values the C answers
 * when the marks are off (0 for enabled/enable, -1 for an unset mark). Every other
 * symbol stays required, and a library missing one still fails with its path.
 */
const OPTIONAL_STARTUP_MARKS: Record<string, () => number> = {
	shim_startup_marks_enabled: () => 0,
	shim_startup_enable: () => 0,
	shim_startup_mark_ns: () => -1,
	shim_startup_mark_now: () => -1,
};

function assertBound(path: string, bound: Record<string, unknown>, symbols: Symbols): void {
	for (const name of Object.keys(symbols)) {
		if (typeof bound[name] !== "function") {
			throw new Error(`crust: shim ${path} does not export ${name}`);
		}
	}
}

/** Bind a shipped library against the same table TinyCC compiled against. */
export function openShim(path: string, symbols: Symbols): Shim {
	try {
		const library = dlopen(path, symbols);
		assertBound(path, library.symbols as Record<string, unknown>, symbols);
		return library as unknown as Shim;
	} catch (error) {
		const optional = Object.keys(symbols).filter((name) => name in OPTIONAL_STARTUP_MARKS);
		if (optional.length === 0) throw error;
		const core = Object.fromEntries(
			Object.entries(symbols).filter(([name]) => !(name in OPTIONAL_STARTUP_MARKS)),
		) as Symbols;
		let library: ReturnType<typeof dlopen>;
		try {
			library = dlopen(path, core);
		} catch {
			// The failure is not the optional marks: surface the original error, by name.
			throw error;
		}
		assertBound(path, library.symbols as Record<string, unknown>, core);
		const stubs: Record<string, () => number> = {};
		for (const name of optional) stubs[name] = OPTIONAL_STARTUP_MARKS[name] as () => number;
		return {
			symbols: { ...library.symbols, ...stubs },
			close: () => library.close(),
		} as unknown as Shim;
	}
}
