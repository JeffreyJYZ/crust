/**
 * The compile half of `crust build`: `bun compile --trim` (AOT) into a directory only this run
 * owns, then one rename when the binary is whole. Split from `build.ts` to stay under the line
 * cap; the reason the staging exists is the interrupted-build defect, recorded here.
 */

import { mkdtemp, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { assertBunCompile } from "./aot";

/** The compiled binary, already at `binaryPath`. */
export interface CompiledBinary {
	/** The path the caller should read: `binaryPath`, or its `.exe` twin on Windows. */
	path: string;
	bytes: number;
}

/** What `crust build --no-aot` turns off. `--trim` is not optional, so it is not here. */
export interface CompileOptions {
	/** AOT, the default. `false` compiles a JIT binary with no type gate. */
	aot?: boolean;
}

/**
 * AOT by default, `--trim` always, and two flags that are mandatory rather than optional:
 * `--aot-allow-code-from-disk` keeps computed `import()` working (an app that computes plugin
 * paths, and crust's own config and extension loading) — AOT-only, refused beside `--no-aot`,
 * and pointless there because a JIT binary reads code from disk anyway — and
 * `--compile-autoload-dotenv` keeps the `.env` autoload AOT otherwise turns off. Top-level
 * await is first-class under AOT, so the template shape (`await app.run()`) needs no fallback,
 * and `--bytecode` is gone: AOT subsumes its win (a smaller binary, a faster first launch).
 * AOT also type-checks the whole graph, so a type error fails the build with the checker's
 * `file:line`; `--no-aot` is the escape hatch for an app whose types AOT rejects.
 */
async function compileTo(entry: string, staging: string, options: CompileOptions): Promise<void> {
	assertBunCompile();
	const args = [
		"bun",
		"compile",
		"--trim",
		"--compile-autoload-dotenv",
		...(options.aot === false ? ["--no-aot"] : ["--aot-allow-code-from-disk"]),
		"--outfile",
		staging,
		entry,
	];
	const compiled = Bun.spawnSync(args, { stdout: "inherit", stderr: "pipe" });
	if (compiled.exitCode === 0) return;
	const complaint = compiled.stderr ? new TextDecoder().decode(compiled.stderr) : "";
	throw new Error(`bun compile failed (exit ${compiled.exitCode}):\n${complaint.trim()}`);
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
	compile: (entry: string, staging: string, options: CompileOptions) => Promise<void> = compileTo,
	options: CompileOptions = {},
): Promise<CompiledBinary> {
	const binaryPath = join(outDir, binaryName);
	const stagingDir = await mkdtemp(join(outDir, `.${binaryName}-build-`));
	const staging = join(stagingDir, `${binaryName}${process.platform === "win32" ? ".exe" : ""}`);
	try {
		await compile(entry, staging, options);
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
