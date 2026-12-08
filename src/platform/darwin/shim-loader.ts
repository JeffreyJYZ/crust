/**
 * Where a prebuilt shim comes from, and the one place the TinyCC fallback is
 * decided. Contract: docs/plan/shim-dylib/00-contract.md.
 *
 * A candidate that exists is never skipped: a broken shipped library must fail
 * loudly with its path, not be masked by a fresh TinyCC compile.
 */
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Shim } from "./shim-symbols.ts";

export interface ShimEnv {
	execPath: string;
	platform: string;
	arch: string;
	cwd: string;
	/** The crust package this code runs from; the real one unless a test substitutes it. */
	packageRoot?: string;
}

/**
 * The crust package root this module lives in: a checkout, an installed copy, the
 * framework cache a compiled binary materialised, or the embedded tree itself.
 * Found by the `package.json` every one of those carries, six ancestors at most.
 */
export function packageRoot(start: string = import.meta.dir): string {
	let dir = start;
	for (let depth = 0; depth < 6; depth++) {
		if (existsSync(join(dir, "package.json"))) return dir;
		const parent = dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	// src/platform/darwin is three levels below the root when nothing is found.
	return resolve(start, "..", "..", "..");
}

/** The real machine values, read at load time so tests can substitute them. */
export function runtimeEnv(): ShimEnv {
	return {
		execPath: process.execPath,
		platform: process.platform,
		arch: process.arch,
		cwd: process.cwd(),
		packageRoot: packageRoot(),
	};
}

/** Artefact naming from the contract; the extension follows the platform. */
export function shimName(platform: string, arch: string): string {
	return `libcrust-shim-${platform}-${arch}.${platform === "darwin" ? "dylib" : "so"}`;
}

export interface ShimCandidate {
	path: string;
	source: "bundle" | "dist" | "framework";
}

/**
 * Bundle layout beside the executable first, then a built artefact in the
 * project, then the one this crust package carries. The last is what makes dev
 * from an installed crust or a compiled binary find the same library the build
 * shipped, instead of compiling one because the working directory is the app.
 */
export function shimCandidates(env: ShimEnv): ShimCandidate[] {
	const name = shimName(env.platform, env.arch);
	const folder = dirname(env.execPath);
	const bundle =
		env.platform === "darwin" ? join(folder, "..", "Frameworks", name) : join(folder, name);
	const root = env.packageRoot ?? packageRoot();
	return [
		{ path: bundle, source: "bundle" },
		{ path: join(env.cwd, "dist", "native", name), source: "dist" },
		{ path: join(root, "dist", "native", name), source: "framework" },
	];
}

export interface ShimLoader {
	exists(path: string): boolean;
	open(path: string): Shim;
	compile(): Shim;
}

export type ShimOrigin = "bundle" | "dist" | "framework" | "compile";

export interface ShimResolution {
	shim: Shim;
	origin: ShimOrigin;
	path?: string;
}

/** What the process actually used, recorded where the branch is taken. */
export interface ShimOriginReport {
	kind: "bundle" | "dist" | "framework" | "compiled";
	path?: string;
	bytes?: number;
	durationMs?: number;
}

let lastOrigin: ShimOriginReport | undefined;

/** Route of the most recent load in this process; call after `shim()`. */
export function shimOrigin(): ShimOriginReport {
	return lastOrigin ?? { kind: "compiled" };
}

/** The first candidate that exists, in contract order. Never opens it. */
export function locateShim(
	loader: Pick<ShimLoader, "exists">,
	env: ShimEnv = runtimeEnv(),
): ShimCandidate | undefined {
	return shimCandidates(env).find((candidate) => loader.exists(candidate.path));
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
	const candidate = locateShim(loader, env);
	if (candidate !== undefined) {
		const started = performance.now();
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
			durationMs: performance.now() - started,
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
