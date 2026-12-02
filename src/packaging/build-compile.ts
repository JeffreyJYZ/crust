/**
 * The compile half of `crust build`: `bun build --compile` into a directory only this run owns,
 * then one rename when the binary is whole. Split from `build.ts` to stay under the line cap;
 * the reason the staging exists is the interrupted-build defect, recorded here.
 */

import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { supportsAot } from "./aot";
import { runOrThrow } from "./exec";

/** The compiled binary, already at `binaryPath`. */
export interface CompiledBinary {
	/** The path the caller should read: `binaryPath`, or its `.exe` twin on Windows. */
	path: string;
	bytes: number;
}

/**
 * `--trim` always; whether it bites depends on the interpreter. Stable 1.4.4 strips nothing
 * (byte-identical, measured). Canary bought 85.27 MiB -> 53.10 MiB on examples/hello, but stable
 * 1.4.4 accepts `--aot` with no size change at all, so the flag is free future-proofing, not a
 * claimed win. AOT is not faster (215.2 ms vs 211.9 ms on a 300M loop), so it buys size alone,
 * and `--aot-allow-code-from-disk` costs 4.14 MiB so it is added only on the retry after AOT
 * refuses a dynamic `import()` — the one case it exists for. AOT is a `bun build --compile` flag,
 * not a `bun compile` subcommand; the latter does not exist on stable 1.4.4.
 */
async function compileTo(entry: string, staging: string): Promise<void> {
	const aot = supportsAot();
	const args = ["bun", "build", "--compile", "--trim", ...(aot ? ["--aot"] : [])];
	const out = ["--outfile", staging, entry];
	if (!aot) {
		await runOrThrow([...args, ...out]);
		return;
	}
	const first = Bun.spawnSync([...args, ...out], { stdout: "inherit", stderr: "pipe" });
	const complaint = first.stderr ? new TextDecoder().decode(first.stderr) : "";
	if (first.exitCode === 0) return;
	if (/dynamic (import|path)|aot-allow-code-from-disk/.test(complaint)) {
		console.log(
			"  aot       the entry imports code at run time, so this build allows it from disk (+4.1 MiB)",
		);
		await runOrThrow([...args, "--aot-allow-code-from-disk", ...out]);
		return;
	}
	throw new Error(
		`bun build --compile --aot failed (exit ${first.exitCode}):\n${complaint.trim()}`,
	);
}

/**
 * Bun appends `.exe` on Windows when the outfile carries no extension, so the path it actually
 * wrote is read back rather than assumed — a wrong guess is an `ENOENT` on the one host where
 * nobody can see the build.
 */
async function compiledBinary(path: string): Promise<string | undefined> {
	for (const candidate of [path, `${path}.exe`]) {
		const info = await stat(candidate).catch(() => undefined);
		if (info?.isFile() === true && info.size > 0) return candidate;
	}
	return undefined;
}

/**
 * Compile `entry` into `outDir/binaryName`.
 *
 * A run killed by Ctrl-C, OOM or a full disk otherwise leaves a truncated `dist/crust-app` that a
 * later `crust package`/`crust run` treats as the build. So each run compiles into a directory
 * only it owns and renames when the binary is whole — which also means two concurrent builds into
 * one output cannot compile over each other's partial file; only the final rename is shared, and
 * the last writer wins.
 */
export async function compileApp(
	entry: string,
	outDir: string,
	binaryName: string,
	/** The compiler, injected so a test can leave a partial file and throw after the write. */
	compile: (entry: string, staging: string) => Promise<void> = compileTo,
): Promise<CompiledBinary> {
	const binaryPath = join(outDir, binaryName);
	const stagingDir = await mkdtemp(join(outDir, `.${binaryName}-build-`));
	const staging = join(stagingDir, `${binaryName}${process.platform === "win32" ? ".exe" : ""}`);
	try {
		await compile(entry, staging);
		const compiled = await compiledBinary(staging);
		if (compiled === undefined) throw new Error(`bun wrote no binary at ${staging}`);
		// The Windows suffix is preserved because exec/LoadLibrary and `findBuildArtifact` use it.
		const destination = compiled.endsWith(".exe") ? `${binaryPath}.exe` : binaryPath;
		await rm(destination, { force: true }).catch(() => undefined);
		await rename(compiled, destination);
		return { path: destination, bytes: (await stat(destination)).size };
	} finally {
		// Empty once renamed; an interrupted build leaves one behind, and a `dist` of
		// `.crust-app-build-*` dirs is disk nobody reclaims.
		await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
	}
}
