/**
 * One loader for the darwin C units beside the main shim. Each unit used to be
 * compiled by TinyCC on first use; this lets the same prebuilt library the main
 * shim loads serve every unit, and keeps that compile as the fallback.
 *
 * A unit is one translation unit with its own static state, so each binds its own
 * symbol table from the shared library. `dlopen` on an already-loaded path is
 * cheap, the expensive part is the first load, which the main shim already paid.
 */
import { cc, dlopen } from "bun:ffi";
import { materialiseNativeSource } from "@/native-source.ts";
import { auditFlags, shimAuditEnabled } from "./shim-audit.ts";
import {
	runtimeEnv,
	shimCandidates,
	shimExists,
	type ShimEnv,
	type ShimOriginReport,
} from "./shim-loader.ts";

type Symbols = Parameters<typeof dlopen>[1];

export interface NativeUnitSpec {
	/** Report label and source-cache name, e.g. `menu`. */
	name: string;
	/** The audited C source, exactly what TinyCC compiles. */
	source: string;
	/** TinyCC flags, frameworks included; the audit define is added per call. */
	flags: string[];
	/** What the unit binds; every name must exist in a prebuilt library. */
	symbols: Symbols;
}

const origins = new Map<string, ShimOriginReport>();

/** Route and duration of every unit loaded so far in this process. */
export function unitOrigins(): Record<string, ShimOriginReport> {
	return Object.fromEntries(origins);
}

/** Identity helper that keeps every exported spec checked against the interface. */
export function nativeUnit(spec: NativeUnitSpec): NativeUnitSpec {
	return spec;
}

export interface UnitLoadOptions {
	/** Substitute the machine values in a test. */
	env?: ShimEnv;
	/** Substitute the filesystem check in a test. */
	exists?: (path: string) => boolean;
}

/**
 * The prebuilt library when one exists and can serve this unit, TinyCC otherwise.
 * Audit mode needs per-unit counters, which only a fresh compile of that unit has.
 *
 * A library that lacks this unit is not fatal: the release asset for a tag can be
 * older than the code that reads it, and the cache keeps whatever that tag published.
 * The main shim still refuses a present-but-broken library loudly; a unit is an
 * accelerator, so it says one line and compiles instead.
 */
export function loadUnit<T>(spec: NativeUnitSpec, options: UnitLoadOptions = {}): T {
	if (!shimAuditEnabled()) {
		const exists = options.exists ?? shimExists;
		// Every candidate, not only the first that exists: a cache or release library from another
		// tag can be present and still lack this unit, and stopping at it compiled here while the
		// planted library beneath it could have served the unit (measured 2026-12-11, the suite's
		// packaging tests populate ~/.cache/crust/native before this file runs).
		for (const candidate of shimCandidates(options.env ?? runtimeEnv())) {
			if (!exists(candidate.path)) continue;
			const started = performance.now();
			const loaded = openPrebuilt(spec, candidate.path);
			if (loaded !== undefined) {
				origins.set(spec.name, {
					kind: candidate.source,
					path: candidate.path,
					durationMs: performance.now() - started,
				});
				return loaded as T;
			}
		}
	}
	const started = performance.now();
	const library = cc({
		source: materialiseNativeSource(`crust-${spec.name}`, spec.source),
		flags: [...spec.flags, ...auditFlags()],
		symbols: spec.symbols,
	});
	origins.set(spec.name, { kind: "compiled", durationMs: performance.now() - started });
	return library as unknown as T;
}

/** The unit bound from `path`, or undefined when that library cannot serve it. */
function openPrebuilt(spec: NativeUnitSpec, path: string): unknown {
	let library: ReturnType<typeof dlopen>;
	try {
		library = dlopen(path, spec.symbols);
	} catch (cause) {
		noteUnavailable(spec, path, cause instanceof Error ? cause.message : String(cause));
		return undefined;
	}
	const bound = library.symbols as Record<string, unknown>;
	const missing = Object.keys(spec.symbols).filter((name) => typeof bound[name] !== "function");
	if (missing.length > 0) {
		noteUnavailable(spec, path, `missing ${missing.join(", ")}`);
		return undefined;
	}
	return library;
}

/** One line, naming the library and the reason, never a silent skip. */
function noteUnavailable(spec: NativeUnitSpec, path: string, detail: string): void {
	console.error(
		`crust: native unit ${spec.name} unavailable in ${path} (${detail}); ` +
			"compiling it with TinyCC",
	);
}
