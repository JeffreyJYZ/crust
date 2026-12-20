/**
 * The toolchain gate. Crust compiles with `bun compile --trim` (AOT), which exists from
 * Bun 1.5.0; stable 1.4.x answers `Script not found compile` (exit 1) to the subcommand.
 * There is no fallback: a build on an older Bun refuses here with the minimum version named,
 * rather than dying mid-compile on Bun's own wording or silently producing a JIT binary.
 * The probe compiles one scratch entry and caches the boolean, because the answer is a
 * property of the Bun on PATH, not of the project being built.
 */
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The first Bun whose `compile` subcommand crust builds with. */
export const MINIMUM_BUN = "1.5.0";

let cached: boolean | undefined;

/** `bun --version`, the version the gate's error names when it refuses. */
export function bunVersion(): string {
	const version = Bun.spawnSync(["bun", "--version"], { stdout: "pipe", stderr: "ignore" });
	return version.stdout.toString().trim();
}

function probe(): boolean {
	const dir = mkdtempSync(join(tmpdir(), "crust-compile-probe-"));
	const entry = join(dir, "entry.ts");
	const out = join(dir, "probe");
	try {
		writeFileSync(entry, "console.log('compile-probe')\n");
		const compiled = Bun.spawnSync(["bun", "compile", "--trim", "--outfile", out, entry], {
			stdout: "ignore",
			stderr: "ignore",
		});
		return (
			compiled.exitCode === 0 &&
			[out, `${out}.exe`].some((p) => existsSync(p) && statSync(p).size > 0)
		);
	} catch {
		return false;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** One probe per process; the toolchain is a property of the Bun doing the building. */
export function supportsBunCompile(): boolean {
	if (cached === undefined) cached = probe();
	return cached;
}

/**
 * Refuse a build on a toolchain without `bun compile`. Called before every compile crust
 * spawns — `crust build`, the standalone builder — so both fail with this one message
 * instead of Bun's `Script not found compile`.
 */
export function assertBunCompile(): void {
	if (supportsBunCompile()) return;
	throw new Error(
		`crust needs bun >= ${MINIMUM_BUN} (bun compile --trim); found ${bunVersion()}`,
	);
}
