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

/** Bind a shipped library against the same table TinyCC compiled against. */
export function openShim(path: string, symbols: Symbols): Shim {
	const library = dlopen(path, symbols);
	const bound = library.symbols as Record<string, unknown>;
	for (const name of Object.keys(symbols)) {
		if (typeof bound[name] !== "function") {
			throw new Error(`crust: shim ${path} does not export ${name}`);
		}
	}
	return library as unknown as Shim;
}
