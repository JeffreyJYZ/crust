#!/usr/bin/env bun
/**
 * Compile the shim once, in CI or on a developer machine, into dist/native/<contract name>.
 * The C comes from the same `shimSource` the runtime hands to TinyCC (darwin via `auditSource`),
 * so a shipped library and a checkout's fallback cannot drift. On darwin the one library also
 * carries every C unit the launch path loads; every artefact is dlopened and resolved against
 * the runtime's own symbol declarations before this script exits green.
 *
 *   bun run build:native                       # host target
 *   bun run build:native -- --target bun-darwin-x64
 */
import { copyFile, mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { shimSource as darwinSource } from "../src/platform/darwin/shim-source.ts";
import { auditSource } from "../src/platform/darwin/shim-audit.ts";
import { shimSource as linuxSource } from "../src/platform/linux/shim-source.ts";
import { shimSource as windowsSource } from "../src/platform/windows/shim-source.ts";
import { hostTarget, TARGETS, type Target } from "./release/targets.ts";
import { darwinCommand, unitSymbolNames, writeDarwinSources } from "./build-native/darwin.ts";
import { compileCommand, locateCompiler, planFor, type BuildPlan } from "./build-native/plan.ts";
import { expectedSymbols, requireFrameworks, verifySymbols } from "./build-native/verify.ts";

const ROOT = resolve(import.meta.dir, "..");
const OUT = join(ROOT, "dist", "native");
const BUILD = join(OUT, ".build");

interface Args {
	target?: string;
}

function targetArg(): Target {
	const cli = cac("build-native");
	cli.option("--target <target>", `release target: ${Object.keys(TARGETS).join(", ")}`);
	cli.help();
	const { options } = cli.parse(process.argv, { run: false }) as unknown as { options: Args };
	const requested = options.target;
	if (requested === undefined) {
		const host = hostTarget();
		if (host === undefined)
			throw new Error(
				`no release target for ${process.platform}-${process.arch}; pass --target`,
			);
		return host;
	}
	if (!(requested in TARGETS))
		throw new Error(
			`unknown target ${requested}; expected one of ${Object.keys(TARGETS).join(", ")}`,
		);
	return requested as Target;
}

/** Source identity: one translation unit, the same bytes the TinyCC path compiles. */
function sourceFor(platform: string): string {
	if (platform === "darwin") return auditSource(darwinSource);
	if (platform === "linux") return linuxSource;
	return windowsSource;
}

/** MSVC exports nothing unless a .def names it; this one is generated from windowsShimSymbols. */
function defFor(names: string[]): string {
	return `EXPORTS\n${names.map((name) => `    ${name}`).join("\n")}\n`;
}

function run(command: string[]): void {
	const compiler = command[0] ?? "";
	const result = Bun.spawnSync(command, {
		cwd: ROOT,
		stdout: "pipe",
		stderr: "pipe",
	});
	const output = `${result.stdout.toString()}${result.stderr.toString()}`.trim();
	// A binary that cannot be started answers null, not 1. Never call that a source build failure.
	if (result.exitCode === null)
		throw new Error(`compiler not found: ${compiler} (could not be started; check PATH)`);
	if (result.exitCode !== 0) throw new Error(`compiler exited ${result.exitCode}\n${output}`);
	// cl.exe reports a swallowed `/DEF` as warning D9002 and still exits 0. Hiding a green
	// compiler's diagnostics is how a DLL with zero exports looked like a clean build until
	// the symbol proof; print them so the cause is in the same log line as the command.
	if (output.length > 0) console.log(`  compiler  ${output}`);
}

/** Size, cross-compile honesty and the symbol proof every artefact passes. */
async function finish(out: string, plan: BuildPlan, names: string[]): Promise<void> {
	const built = await stat(out).catch(() => undefined);
	if (built?.isFile() !== true)
		throw new Error(`compiler exited 0 but produced no library at ${out}`);
	const { size } = built;
	console.log(`  wrote    ${out}  ${size.toLocaleString()} bytes`);
	if (plan.cross)
		console.log(
			`  SKIP     dlopen  ${plan.arch} cannot run on ${process.platform}-${process.arch}; ` +
				`the exported table is checked instead`,
		);
	const proof = verifySymbols(out, plan.platform, names, plan.cross);
	console.log(
		`  symbols  ${proof.count} declared, ${proof.missing.length} missing (${proof.method})`,
	);
	if (proof.missing.length > 0) {
		for (const missing of proof.missing) console.log(`  MISSING  ${missing}`);
		throw new Error(`${plan.name} is half-linked; refusing to ship it`);
	}
	console.log(`build-native  PASS  ${plan.target}`);
}

async function main(): Promise<number> {
	const target = targetArg();
	const plan = planFor(target);
	const out = join(OUT, plan.name);

	await mkdir(BUILD, { recursive: true });
	const compiler = locateCompiler(plan);
	console.log(`build-native  ${target} -> ${plan.name}`);

	// darwin: the main shim and every launch-path unit linked into one library.
	if (plan.platform === "darwin") {
		const sources = await writeDarwinSources(BUILD, target, sourceFor("darwin"));
		requireFrameworks(compiler, sources.main);
		const command = darwinCommand(plan, compiler, out, sources);
		console.log(`  compile  ${command.join(" ")}`);
		run(command);
		const names = [...new Set([...expectedSymbols(plan.platform), ...unitSymbolNames()])];
		await finish(out, plan, names);
		return 0;
	}

	const sourceFile = join(BUILD, `${target}.c`);
	await writeFile(sourceFile, sourceFor(plan.platform), "utf8");
	const names = expectedSymbols(plan.platform);
	const defFile = plan.def ? join(BUILD, `${target}.def`) : undefined;
	if (defFile !== undefined) await writeFile(defFile, defFor(names), "utf8");
	// LINK writes .exp and .lib beside /OUT when the .def exports names. Aim it at the
	// scratch directory so dist/native/ holds only contract-named artefacts; the DLL itself
	// is copied to its contract name afterwards. darwin/linux keep compiling straight to out.
	const linkOut = plan.platform === "windows" ? join(BUILD, `${target}.dll`) : out;
	const command = compileCommand(plan, compiler, sourceFile, linkOut, defFile);
	console.log(`  compile  ${command.join(" ")}`);
	run(command);
	if (linkOut !== out) {
		await copyFile(linkOut, out);
		console.log(`  copied   ${linkOut} -> ${out}`);
	}
	await finish(out, plan, names);
	return 0;
}

try {
	process.exit(await main());
} catch (error) {
	console.error(`build-native  FAIL  ${error instanceof Error ? error.message : String(error)}`);
	process.exit(1);
}
