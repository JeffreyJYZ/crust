import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { supportsBunCompile } from "./aot";
import { compileApp } from "./build-compile";

/**
 * The real-compiler behaviours AOT brings to `crust build`: the type gate (`bun compile`
 * type-checks the whole graph and fails the build), the `--no-aot` escape hatch, computed
 * dynamic imports through `--aot-allow-code-from-disk`, and `.env` autoload through
 * `--compile-autoload-dotenv`. Every case compiles and runs a real binary, so they register
 * only where `bun compile --trim` exists (Bun >= 1.5.0); on the 1.4 toolchain they skip, and
 * `aot.test.ts` pins the gate's refusal there instead.
 */

const withCompiler = supportsBunCompile() ? test : test.skip;

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function outDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-compile-aot-"));
	roots.push(dir);
	return dir;
}

describe("compileApp, AOT", () => {
	withCompiler(
		"a type error fails the build, naming the checker's code",
		async () => {
			const dir = await outDir();
			const entry = join(dir, "broken.ts");
			await writeFile(entry, 'const n: number = "x";\nconsole.log(n);\n');
			let message = "";
			try {
				await compileApp(entry, dir, "broken-app");
			} catch (error) {
				message = error instanceof Error ? error.message : String(error);
			}
			expect(message).toContain("TS2322");
		},
		60_000,
	);

	withCompiler(
		"a type error builds with --no-aot, the escape hatch",
		async () => {
			const dir = await outDir();
			const entry = join(dir, "broken.ts");
			await writeFile(entry, 'const n: number = "x";\nconsole.log(n);\n');
			const built = await compileApp(entry, dir, "broken-app", undefined, { aot: false });
			const run = Bun.spawnSync([built.path], { stdout: "pipe", stderr: "pipe" });
			expect(run.exitCode).toBe(0);
		},
		60_000,
	);

	withCompiler(
		"a computed dynamic import runs, code from disk allowed",
		async () => {
			const dir = await outDir();
			await writeFile(join(dir, "late.ts"), 'export const value = "late-ok";\n');
			const entry = join(dir, "entry.ts");
			await writeFile(
				entry,
				'const name = "late";\nconst { value } = await import(`./${name}.ts`);\nconsole.log(value);\n',
			);
			const built = await compileApp(entry, dir, "dyn-app");
			const run = Bun.spawnSync([built.path], { cwd: dir, stdout: "pipe", stderr: "pipe" });
			expect(run.exitCode).toBe(0);
			expect(new TextDecoder().decode(run.stdout)).toContain("late-ok");
		},
		60_000,
	);

	withCompiler(
		".env is autoloaded inside the compiled binary",
		async () => {
			const dir = await outDir();
			await writeFile(join(dir, ".env"), "CRUST_AOT_DOTENV_PROBE=dotenv-ok\n");
			const entry = join(dir, "entry.ts");
			await writeFile(entry, 'console.log(process.env.CRUST_AOT_DOTENV_PROBE ?? "unset");\n');
			const built = await compileApp(entry, dir, "env-app");
			const run = Bun.spawnSync([built.path], { cwd: dir, stdout: "pipe", stderr: "pipe" });
			expect(run.exitCode).toBe(0);
			expect(new TextDecoder().decode(run.stdout)).toContain("dotenv-ok");
		},
		60_000,
	);
});
