/**
 * The two halves of a native extension, compile and bindings, proven against each other: the file
 * the generated module names is the file the compiler wrote, and a real `bun` child imports the
 * module and calls the symbol. Each half alone stayed green while `zigclock.ts` shipped naming a
 * `clock.dylib` nobody emitted, so only the joined run is the proof.
 */
import { describe, expect, test } from "bun:test";
import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { writeBindings } from "./extension-bindings";
import { compileExtension } from "./extension-compile";
import { REAL, withDir } from "./extension-test-kit";
import { findTool } from "./extension-tools";

describe("compile and bindings agree on the library name", () => {
	for (const entry of REAL) {
		const label = `${entry.tool}: the generated module names the emitted dylib and a bun child loads it`;
		if (findTool(entry.tool) === undefined) {
			test.skip(`${label}, skipped: ${entry.tool} is not on PATH`);
			continue;
		}
		test(
			label,
			async () => {
				await withDir(async (dir) => {
					const source = join(dir, entry.file);
					await writeFile(source, entry.source, "utf8");
					const outDir = join(dir, "out");
					const compiled = await compileExtension({ file: source, name: "math", outDir });
					expect(compiled.ok).toBe(true);
					if (!compiled.ok) return;

					const generated = await writeBindings({
						outDir,
						name: "math",
						symbols: [{ name: "answer", args: [], returns: "i32" }],
					});
					// Parse the name out of the module's own text: that file must exist on disk.
					const match = /const DYLIB = join\(import\.meta\.dir, "([^"]+)"\);/.exec(
						generated.text,
					);
					expect(match).not.toBeNull();
					const named = match?.[1] ?? "";
					expect((await stat(join(outDir, named))).size).toBeGreaterThan(1024);

					// dlopen needs a real bun process, so assert its exit and the answer it printed.
					const child = Bun.spawnSync({
						cmd: [
							"bun",
							"-e",
							`const m = await import(${JSON.stringify(generated.path)}); console.log(m.answer())`,
						],
					});
					expect(child.exitCode).toBe(0);
					expect(child.stdout.toString().trim()).toBe("42");
				});
			},
			120_000,
		);
	}
});
