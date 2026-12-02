import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileApp } from "./build-compile";

/**
 * The interrupted-build defect: `bun build --compile` writes its outfile incrementally, so a run
 * killed mid-write (Ctrl-C, OOM, full disk) left a truncated `dist/crust-app` that a later
 * `package`/`run` treated as the build. Each run now compiles into a directory it owns and
 * renames only a whole binary, so a failure leaves the previous artefact untouched and no
 * staging directory behind.
 */

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function outDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "crust-compile-"));
	roots.push(dir);
	return dir;
}

describe("compileApp", () => {
	test("a compile that writes a partial file and throws leaves the previous binary intact", async () => {
		const dir = await outDir();
		await writeFile(join(dir, "crust-app"), "previous good build");

		await expect(
			compileApp("main.ts", dir, "crust-app", async (_entry, staging) => {
				// What a killed compiler leaves: bytes on disk, then the failure.
				await writeFile(staging, "trunc");
				throw new Error("killed");
			}),
		).rejects.toThrow("killed");

		expect(await readFile(join(dir, "crust-app"), "utf8")).toBe("previous good build");
		const names = await readdir(dir);
		expect(names.filter((name) => name.startsWith(".crust-app-build-"))).toEqual([]);
	});

	test("a compile that exits cleanly but writes nothing fails without replacing the old binary", async () => {
		const dir = await outDir();
		await writeFile(join(dir, "crust-app"), "previous good build");
		await expect(
			compileApp("main.ts", dir, "crust-app", async () => undefined),
		).rejects.toThrow("bun wrote no binary");
		expect(await readFile(join(dir, "crust-app"), "utf8")).toBe("previous good build");
	});

	test("two concurrent builds into one output each keep their own complete binary", async () => {
		const dir = await outDir();
		const slow = compileApp("a.ts", dir, "crust-app", async (_entry, staging) => {
			await Bun.sleep(20);
			await writeFile(staging, "AAAA");
		});
		const fast = compileApp("b.ts", dir, "crust-app", async (_entry, staging) => {
			await writeFile(staging, "BBBB");
		});
		await Promise.all([slow, fast]);
		// Whichever finished last owns the file, and the bytes are one whole build, never a mix.
		expect(["AAAA", "BBBB"]).toContain((await readFile(join(dir, "crust-app"))).toString());
		const names = await readdir(dir);
		expect(names.filter((name) => name.startsWith(".crust-app-build-"))).toEqual([]);
		expect(await stat(join(dir, "crust-app")).then((info) => info.isFile())).toBe(true);
	});
});
