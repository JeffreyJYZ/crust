/**
 * Where a prebuilt shim comes from, and the one place the TinyCC fallback is
 * decided. Contract: docs/plan/shim-dylib/00-contract.md.
 *
 * A candidate that exists is never skipped: a broken shipped library must fail
 * loudly with its path, not be masked by a fresh TinyCC compile.
 */
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Shim } from "./shim-symbols.ts";

export interface ShimEnv {
	execPath: string;
	platform: string;
	arch: string;
	cwd: string;
}

/** The real machine values, read at load time so tests can substitute them. */
export function runtimeEnv(): ShimEnv {
	return {
		execPath: process.execPath,
		platform: process.platform,
		arch: process.arch,
		cwd: process.cwd(),
	};
}

/** Artefact naming from the contract; the extension follows the platform. */
export function shimName(platform: string, arch: string): string {
	return `libcrust-shim-${platform}-${arch}.${platform === "darwin" ? "dylib" : "so"}`;
}

export interface ShimCandidate {
	path: string;
	source: "bundle" | "dist";
}

/** Bundle layout beside the binary first, then a built artefact in the checkout. */
export function shimCandidates(env: ShimEnv): ShimCandidate[] {
	const name = shimName(env.platform, env.arch);
	const folder = dirname(env.execPath);
	const bundle =
		env.platform === "darwin" ? join(folder, "..", "Frameworks", name) : join(folder, name);
	return [
		{ path: bundle, source: "bundle" },
		{ path: join(env.cwd, "dist", "native", name), source: "dist" },
	];
}

export interface ShimLoader {
	exists(path: string): boolean;
	open(path: string): Shim;
	compile(): Shim;
}

export type ShimOrigin = "bundle" | "dist" | "compile";

export interface ShimResolution {
	shim: Shim;
	origin: ShimOrigin;
	path?: string;
}

/** What the process actually used, recorded where the branch is taken. */
export interface ShimOriginReport {
	kind: "bundle" | "dist" | "compiled";
	path?: string;
	bytes?: number;
	durationMs?: number;
}

let lastOrigin: ShimOriginReport | undefined;

/** Route of the most recent load in this process; call after `shim()`. */
export function shimOrigin(): ShimOriginReport {
	return lastOrigin ?? { kind: "compiled" };
}

function fileSize(path: string): number | undefined {
	try {
		return statSync(path).size;
	} catch {
		return undefined; // a fake loader in a test has no file on disk
	}
}

/**
 * First existing candidate wins. A file that exists but fails to open is a hard
 * error naming that path; only the absence of every file reaches TinyCC.
 */
export function loadShim(loader: ShimLoader, env: ShimEnv = runtimeEnv()): ShimResolution {
	for (const candidate of shimCandidates(env)) {
		if (!loader.exists(candidate.path)) continue;
		let shim: Shim;
		try {
			shim = loader.open(candidate.path);
		} catch (cause) {
			const detail = cause instanceof Error ? cause.message : String(cause);
			throw new Error(
				`crust: shim ${candidate.path} exists but could not be loaded: ${detail}`,
				{
					cause,
				},
			);
		}
		const bytes = fileSize(candidate.path);
		lastOrigin = {
			kind: candidate.source,
			path: candidate.path,
			...(bytes === undefined ? {} : { bytes }),
		};
		return { shim, origin: candidate.source, path: candidate.path };
	}
	const started = performance.now();
	const shim = loader.compile();
	lastOrigin = { kind: "compiled", durationMs: performance.now() - started };
	return { shim, origin: "compile" };
}

/** Real filesystem check; the shipped path is the one index.ts wires up. */
export function shimExists(path: string): boolean {
	return existsSync(path);
}
