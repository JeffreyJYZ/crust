/**
 * The compile half of `crust build`: `bun build --compile` into a directory only this run owns,
 * then one rename when the binary is whole. Split from `build.ts` to stay under the line cap;
 * the reason the staging exists is the interrupted-build defect, recorded here.
 */

import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { runOrThrow } from "./exec";

/** The compiled binary, already at `binaryPath`. */
export interface CompiledBinary {
	/** The path the caller should read: `binaryPath`, or its `.exe` twin on Windows. */
	path: string;
	bytes: number;
}

/**
 * `--trim` always; whether it bites depends on the interpreter. Stable 1.4.4 strips nothing
 * (byte-identical, measured). On top of that, `--bytecode` is tried first: it compiles the
 * bundle to JavaScriptCore bytecode at build time, and measured on the plugin-barrel graph
 * it cut module evaluation from 9.54 ms to 3.65 ms and process boot from 8.32 ms to 3.04 ms.
 * `--aot` measured no gain (9.14 ms on the same graph) and stays out.
 *
 * Bytecode refuses top-level await anywhere in the graph ("Unexpected ." from Bun's parser),
 * and a user entry may legally use it (`await app.run()` is the template shape). Refusing
 * the build would break every such app, so that one failure retries as a plain compile and
 * says so in the build output: the app still builds, it just launches without the bytecode
 * win. Any other bytecode failure is named and thrown, never retried blind.
 */
const TOP_LEVEL_AWAIT = /Unexpected \.|"await" can only be used inside an "async" function/;

async function compileTo(entry: string, staging: string): Promise<void> {
	const args = ["bun", "build", "--compile", "--trim"];
	const out = ["--outfile", staging, entry];
	const first = Bun.spawnSync([...args, "--bytecode", ...out], {
		stdout: "inherit",
		stderr: "pipe",
	});
	if (first.exitCode === 0) return;
	const complaint = first.stderr ? new TextDecoder().decode(first.stderr) : "";
	if (TOP_LEVEL_AWAIT.test(complaint)) {
		console.log(
			"  bytecode  the entry uses top-level await, which bytecode cannot compile, so this build is a plain compile (slower first launch)",
		);
		await runOrThrow([...args, ...out]);
		return;
	}
	throw new Error(
		`bun build --compile --bytecode failed (exit ${first.exitCode}):\n${complaint.trim()}`,
	);
}

/**
 * Bun appends `.exe` on Windows when the outfile carries no extension, so the path it actually
 * wrote is read back rather than assumed, a wrong guess is an `ENOENT` on the one host where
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
 * only it owns and renames when the binary is whole, which also means two concurrent builds into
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
