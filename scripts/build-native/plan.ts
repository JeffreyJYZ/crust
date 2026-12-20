/**
 * The build half of docs/plan/shim-dylib/00-contract.md: one plan per release target, so the
 * compiler, the artefact name and the cross-compile boundary are written down once.
 *
 * This module is deliberately independent of `src/platform/<os>/shim-loader.ts`: that lane is still
 * landing in a separate PR, and a build step that imports an unshipped file cannot build a release.
 * The names and commands here are the contract's; a test checks them against the loader once both
 * sides are on main.
 */
import { TARGETS, type Target } from "../release/targets.ts";

export type Platform = "darwin" | "linux" | "windows";
export type Arch = "arm64" | "x64";

export interface BuildPlan {
	target: Target;
	platform: Platform;
	arch: Arch;
	/** Contract name; the loader looks for exactly this in dist/native/. */
	name: string;
	compiler: string;
	/** Compiler flags before `-o`; the caller appends source and output. */
	flags: string[];
	/** A `.def` is written for MSVC, which exports nothing by default. */
	def: boolean;
	/** Cross-compiled: dlopen of the result is impossible, so the symbol table is read instead. */
	cross: boolean;
	/** What to install when the compiler is absent. */
	install: string;
}

/** Names from the contract table, not from a platform string plus a guessed suffix. */
export const ARTEFACTS: Record<Target, string> = {
	"bun-darwin-arm64": "libcrust-shim-darwin-arm64.dylib",
	"bun-darwin-x64": "libcrust-shim-darwin-x64.dylib",
	"bun-linux-x64": "libcrust-shim-linux-x64.so",
	"bun-linux-arm64": "libcrust-shim-linux-arm64.so",
	"bun-windows-x64": "crust-shim-windows-x64.dll",
	"bun-windows-arm64": "crust-shim-windows-arm64.dll",
} as const;

/** Only Bun's two architecture tokens have a contract artefact. */
export function artefactName(platform: Platform, arch: string): string {
	if (arch !== "arm64" && arch !== "x64")
		throw new Error(`crust: no prebuilt shim for architecture ${arch}`);
	const target = `bun-${platform}-${arch}` as Target;
	const name = ARTEFACTS[target];
	if (name === undefined) throw new Error(`crust: no prebuilt shim for ${platform}-${arch}`);
	return name;
}

/**
 * Cross compilation is a local-development path only: every release runner builds its own OS
 * and arch, because bun 1.5's AOT compile refuses foreign targets. The cross plans stay for a
 * dev machine on another host: macOS arm64 can still emit an x86_64 dylib through the
 * universal SDK, and an x64 Linux box can emit an aarch64 object through a cross compiler the
 * developer installs (CI installs none any more).
 */
export function planFor(
	target: Target,
	hostPlatform = process.platform,
	hostArch = process.arch,
): BuildPlan {
	const entry = TARGETS[target];
	if (entry === undefined) throw new Error(`crust: unknown release target ${target}`);
	const platform = entry.os as Platform;
	const arch = entry.arch as Arch;
	const name = ARTEFACTS[target];
	if (name === undefined) throw new Error(`crust: no shim artefact for ${target}`);
	const cross =
		platform === "darwin" ? arch !== hostArch : platform === "linux" && hostArch !== arch;

	if (platform === "darwin")
		return {
			target,
			platform,
			arch,
			name,
			compiler: "clang",
			flags: [
				"-dynamiclib",
				"-O2",
				"-framework",
				"AppKit",
				"-framework",
				"Foundation",
				"-framework",
				"WebKit",
				"-framework",
				"CoreFoundation",
				"-arch",
				arch === "x64" ? "x86_64" : arch,
			],
			def: false,
			cross,
			install: "install the Xcode Command Line Tools: xcode-select --install",
		};
	if (platform === "linux") {
		const compiler = cross ? `aarch64-linux-gnu-gcc` : "cc";
		return {
			target,
			platform,
			arch,
			name,
			compiler,
			flags: ["-shared", "-fPIC", "-O2"],
			def: false,
			cross,
			install:
				compiler === "cc"
					? "install a C compiler and libc headers (gcc, libc6-dev)"
					: "install the cross compiler and target libc: sudo apt install gcc-aarch64-linux-gnu libc6-dev-arm64-cross",
		};
	}
	return {
		target,
		platform,
		arch,
		name,
		compiler: "cl",
		flags: ["/nologo", "/TC", "/LD", "/O2", "/D_CRT_SECURE_NO_WARNINGS"],
		def: true,
		cross: false,
		install: "run inside a Visual Studio Developer Command Prompt (msvc-dev-cmd on CI)",
	};
}

/** The exact command printed in CI logs, with paths quoted only when they contain spaces. */
export function compileCommand(
	plan: BuildPlan,
	compiler: string,
	source: string,
	out: string,
	def?: string,
): string[] {
	const quote = (path: string) => (/\s/.test(path) ? JSON.stringify(path) : path);
	const argv = [compiler, ...plan.flags, `/Fe:${quote(out)}`, quote(source)];
	if (def !== undefined && plan.platform === "windows") {
		// CL has no `/DEF` option. MS Learn's "Compiler-Controlled LINK Options" says CL
		// forwards `/DEF` only when the .def is a positional file, or via `/link`. `/DEF:` in
		// CL's own argument slot is an unknown option (D9002), silently ignored when the build
		// succeeds, the DLL then exports nothing and every bound name is missing. `/link`
		// must be last: every argument after it goes to LINK, including the source file.
		argv.push("/link", `/DEF:${quote(def)}`);
	}
	if (plan.platform === "darwin" || plan.platform === "linux") {
		const o = argv.indexOf(`/Fe:${quote(out)}`);
		argv.splice(o, 1, "-o", quote(out));
	}
	return argv;
}

/** Bun.which is injectable so the missing-compiler error is testable on any host. */
export function locateCompiler(plan: BuildPlan, which: typeof Bun.which = Bun.which): string {
	const found = which(plan.compiler);
	if (found === null || found === undefined)
		throw new Error(`compiler not found: ${plan.compiler}, ${plan.install} (${plan.target})`);
	return found;
}
