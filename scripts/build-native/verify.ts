/**
 * Symbol proof for a compiled shim. A library that loads but misses one entry point is the
 * `0.2.14` failure all over again: the tree is green and the shipped artefact is broken. Every
 * expected name comes from the declaration the runtime uses, never from a second hand-written list.
 */
import { dlopen, FFIType } from "bun:ffi";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { auditSymbols } from "../../src/platform/darwin/shim-audit.ts";
import { shimSymbols as linuxSymbols } from "../../src/platform/linux/shim-symbols.ts";
import { windowsShimSymbols } from "../../src/platform/windows/ffi.ts";
import type { Platform } from "./plan.ts";
import { peExportNames } from "./pe-exports.ts";

const ROOT = join(import.meta.dir, "../..");
const namesIn = (parts: Array<string | object>): string[] => [
	...new Set(parts.flatMap((part) => (typeof part === "string" ? [part] : Object.keys(part)))),
];

/**
 * The darwin declaration is a TypeScript interface, so it has no runtime object to enumerate.
 * Reading its own source keeps this list tied to the FFI contract instead of a copy that drifts.
 */
function darwinSymbols(): string[] {
	const text = readFileSync(join(ROOT, "src/platform/darwin/shim-symbols.ts"), "utf8");
	const declared = [...text.matchAll(/^\s+(shim_[a-z0-9_]+):\s*LooseSymbol/gm)].map(
		(m) => m[1] ?? "",
	);
	// The runtime's cc() always declares these, and auditSource always exports them.
	return namesIn([...declared, ...Object.keys(auditSymbols)]);
}

/** The runtime's one exported map; the generated .def uses exactly these names. */
function windowsSymbols(): string[] {
	return namesIn([windowsShimSymbols]);
}

/** Never a hand-maintained mirror: every name comes from a declaration the runtime compiles. */
export function expectedSymbols(platform: Platform): string[] {
	const list =
		platform === "darwin"
			? darwinSymbols()
			: platform === "linux"
				? namesIn([linuxSymbols])
				: windowsSymbols();
	if (list.length === 0) throw new Error(`crust: no symbols declared for ${platform}`);
	return list.sort();
}

/** One uniform signature per name is enough to resolve it; nothing here calls the functions. */
function signatures(names: string[]): Record<string, { args: never[]; returns: FFIType }> {
	return Object.fromEntries(
		names.map((name) => [name, { args: [], returns: FFIType.ptr }]),
	) as Record<string, { args: never[]; returns: FFIType.ptr }>;
}

/** Read the exported symbol table. Works for an artefact built on another architecture. */
function exportedNames(path: string, platform: Platform): string[] {
	const tool = Bun.which("nm");
	if (tool === null) throw new Error("crust: nm not found, install binutils / Xcode tools");
	const flags = platform === "darwin" ? ["-gU"] : ["-D", "--defined-only"];
	const run = Bun.spawnSync([tool, ...flags, path], { stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) {
		throw new Error(`crust: nm failed on ${path}: ${run.stderr.toString().trim()}`);
	}
	const found: string[] = [];
	for (const line of run.stdout.toString().split("\n")) {
		const match = line.match(/^\s*[0-9a-fA-F]+\s+\S+\s+(.+)$/);
		let name = match?.[1]?.trim() ?? "";
		if (platform === "darwin" && name.startsWith("_")) name = name.slice(1);
		// Every defined name is kept: units export their own prefixes (menu_api_, tray_,
		// crust_, net_), and the caller's expected list is what decides which matter.
		if (name.length > 0) found.push(name);
	}
	return found;
}

export interface SymbolProof {
	/** dlopen, an ELF/Mach-O symbol table, or a PE export directory. */
	method: "dlopen" | "nm" | "pe";
	missing: string[];
	count: number;
}

/**
 * `cross` is set when this host cannot load the artefact's architecture. `nm` still proves every
 * name is exported, and the workflow prints that rather than pretending a foreign ELF was loaded.
 */
export function verifySymbols(
	path: string,
	platform: Platform,
	names: string[] = expectedSymbols(platform),
	cross = false,
): SymbolProof {
	// GNU nm cannot read a PE, and a Windows runner need not ship it. Read the export directory
	// instead: a DLL linked without a .def can load with ZERO exports, which dlopen alone would
	// only discover symbol by symbol. Cross-built ELF/Mach-O artefacts use their symbol table
	// because this host cannot load a foreign architecture.
	if (platform === "windows") {
		const exported = new Set(peExportNames(path));
		const missing = names.filter((name) => !exported.has(name));
		// The PE export directory is the authority for what a loader can bind on Windows.
		// Return on success too: a foreign-host dlopen (or a DLL whose transitive dependency
		// is absent on this runner) would otherwise hide the `0 missing` proof behind an
		// unrelated load error, which is exactly the log gap this check exists to close.
		return { method: "pe", missing, count: names.length };
	} else {
		const exported = new Set(exportedNames(path, platform));
		const missing = names.filter((name) => !exported.has(name));
		if (cross) return { method: "nm", missing, count: names.length };
		if (missing.length > 0) return { method: "dlopen", missing, count: names.length };
	}
	const missing: string[] = [];
	try {
		const library = dlopen(path, signatures(names));
		for (const name of names) {
			if (typeof library.symbols[name] !== "function") missing.push(name);
		}
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		const named = names.filter((name) => detail.includes(name));
		throw new Error(
			`crust: ${path} exists but could not be loaded` +
				(named.length > 0 ? ` (missing ${named.join(", ")})` : "") +
				`: ${detail}`,
			{ cause: error },
		);
	}
	return { method: "dlopen", missing, count: names.length };
}

/** The darwin frameworks are link-time requirements; probe them before the real compile. */
export function requireFrameworks(compiler: string, source: string): void {
	const frameworks = ["AppKit", "Foundation", "WebKit", "CoreFoundation"];
	const flags = frameworks.flatMap((name) => ["-framework", name]);
	const probe = Bun.spawnSync([compiler, "-x", "c", "-fsyntax-only", ...flags, source], {
		stdout: "pipe",
		stderr: "pipe",
	});
	if (probe.exitCode !== 0) {
		throw new Error(
			`crust: a darwin framework is missing (${frameworks.join(", ")}): ` +
				probe.stderr.toString().trim(),
		);
	}
}
