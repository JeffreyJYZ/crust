/**
 * Compile the app's entry with Bun, then assemble the bundle around it. The compile is
 * `bun compile --trim` (AOT, the default) with `--aot-allow-code-from-disk` and
 * `--compile-autoload-dotenv` always on; `--no-aot` is the escape hatch for an app whose types
 * the AOT gate rejects. Measured (the design page (`site/app/docs/design/page.mdx`),
 * `research/packaging.md` §1): AOT plus `--trim` puts the app binary near 64 MiB, so the
 * honest claim stays "no bundled Chromium", not "small": the floor is Bun plus its runtime,
 * roughly ten times Tauri's.
 */

import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { bundlesApp, type AssembleAppOptions, type AssembledApp } from "./app";
import { compileApp } from "./build-compile";
import { resolveAndPlaceNative } from "./native-place.ts";
import { copySidecars } from "./sidecar-copy.ts";

export { copySidecars } from "./sidecar-copy.ts";

export interface BuildOptions {
	/** Bun entry file to compile, e.g. `src/index.ts`. */
	entry: string;
	/** Filename inside `Contents/MacOS/`, e.g. `crust-app`. */
	binaryName: string;
	/** Directory for both the compiled binary and the `.app`. Defaults to `dist`. */
	outDir?: string;
	/** Bundle metadata; `binary` and `outDir` are supplied by this function. */
	app: Omit<AssembleAppOptions, "binary" | "outDir">;
	/** Project root that relative `sidecars` paths resolve against. Defaults to cwd. */
	projectDir?: string;
	/** Running crust version when the app's manifest has no release pin. */
	crustVersion?: string;
	/** Relative paths of binaries to ship beside the app's executable (0755). */
	sidecars?: readonly string[];
	/** `crust build --no-aot`: a JIT binary with no type gate. AOT is the default. */
	noAot?: boolean;
	/** Print the two size lines as the build runs. Defaults to true. */
	verbose?: boolean;
}

export interface BuildResult {
	binaryPath: string;
	binaryBytes: number;
	entry: string;
	/** The assembled `.app`, present only where the shipping product is a bundle (darwin). */
	assembled?: AssembledApp;
	/** One `native: …` line for the build summary: which shim path this build took. */
	nativeSummary: string;
}

/** Byte count the way the docs quote it. `MiB` is 1,048,576 bytes. */
export function formatBytes(bytes: number): string {
	if (bytes >= 1024 * 1024) {
		return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
	}
	if (bytes >= 1024) {
		return `${(bytes / 1024).toFixed(1)} KiB`;
	}
	return `${bytes} B`;
}

/**
 * Compile, then assemble a bundle on darwin only. Does not sign. Two numbers, reported separately on purpose: the compiled binary is what `bun compile` produced, the assembled bundle is what a recipient's disk gives up, one number for both would hide which half grew.
 */
export async function buildApp(options: BuildOptions): Promise<BuildResult> {
	const outDir = resolve(options.outDir ?? "dist");
	const binaryPath = join(outDir, options.binaryName);

	const entryStat = await stat(options.entry).catch(() => undefined);
	if (!entryStat?.isFile()) {
		throw new Error(
			`crust: build entry ${options.entry} does not exist, create the backend entry ` +
				`src/main.ts or main.ts, or pass --entry <path>`,
		);
	}
	await mkdir(outDir, { recursive: true });

	const compiled = await compileApp(options.entry, outDir, options.binaryName, undefined, {
		aot: options.noAot !== true,
	});
	const written = compiled.path;
	const binaryBytes = compiled.bytes;

	// Resolve the shim after compilation and before placement. The CLI prints the
	// outcome in the build summary so a user can tell a fetched artefact from a
	// cached one, or from the TinyCC-at-launch path, without opening the bundle.
	const placement = await resolveAndPlaceNative({
		projectDir: options.projectDir ?? process.cwd(),
		outDir,
		version: options.crustVersion,
		print: console.log,
		binary: written,
		app: options.app,
		bundles: bundlesApp(process.platform),
	});
	const assembled = placement.assembled;
	// On macOS the executable sits in `Contents/MacOS` and the manifest in `Contents/Resources`:
	// a JSON file beside the executable is nested code to codesign and breaks the ad-hoc seal.
	// Off darwin the flat binary's own directory holds both.
	const executablePath = assembled?.executablePath ?? written;
	try {
		await copySidecars({
			names: options.sidecars ?? [],
			projectDir: options.projectDir ?? process.cwd(),
			targetDir: dirname(executablePath),
			manifestDir: assembled
				? join(dirname(dirname(executablePath)), "Resources")
				: undefined,
		});
	} catch (error) {
		// A sidecar deleted between config validation and this copy is the TOCTOU case the
		// message already names, but the `.app` was renamed into place before this point  -
		// so the failure would leave a complete-looking bundle whose declared sidecar is
		// absent. Remove it: a build that reports failure must leave nothing shippable.
		// Off darwin the flat binary is the shipped artefact too, so remove it either way.
		if (assembled) {
			await rm(assembled.appPath, { recursive: true, force: true }).catch(() => undefined);
		}
		await rm(written, { force: true }).catch(() => undefined);
		throw error;
	}

	if (options.verbose !== false) {
		console.log(
			`binary    ${formatBytes(binaryBytes).padStart(9)}  ${binaryBytes} bytes  ${written}`,
		);
		if (assembled) {
			console.log(
				`assembled ${formatBytes(assembled.assembledBytes).padStart(9)}  ` +
					`${assembled.assembledBytes} bytes  ${assembled.appPath}`,
			);
		}
	}

	return {
		...(assembled ? { assembled } : {}),
		binaryPath: written,
		binaryBytes,
		entry: options.entry,
		nativeSummary: placement.summary,
	};
}
