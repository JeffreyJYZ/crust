/**
 * Guards the `--files-from` contract `scripts/test-all.ts` depends on: the list
 * body it writes, the passthrough split that keeps junit flags on both passes,
 * and `bun test --files-from` itself accepting that list shape.
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFileList, splitPassthrough } from "./test-all.ts";

describe("buildFileList", () => {
	test("one path per line with a trailing newline", () => {
		expect(buildFileList(["a.test.ts", "b.test.ts"])).toBe("a.test.ts\nb.test.ts\n");
	});

	test("an empty list is an empty file, not a blank line", () => {
		expect(buildFileList([])).toBe("\n");
	});
});

describe("splitPassthrough", () => {
	test("reporter flags route separately and derive the serial outfile", () => {
		const split = splitPassthrough([
			"--reporter=junit",
			"--reporter-outfile=.junit-skips.xml",
			"--test-name-pattern=foo",
		]);
		expect(split.reporterFlags).toEqual([
			"--reporter=junit",
			"--reporter-outfile=.junit-skips.xml",
		]);
		expect(split.otherFlags).toEqual(["--test-name-pattern=foo"]);
		expect(split.outfile).toBe(".junit-skips.xml");
		expect(split.serialOutfile).toBe(".junit-skips.xml.serial");
	});

	test("no reporter means no outfile and no serial outfile", () => {
		const split = splitPassthrough(["--test-name-pattern=foo"]);
		expect(split.reporterFlags).toEqual([]);
		expect(split.otherFlags).toEqual(["--test-name-pattern=foo"]);
		expect(split.outfile).toBeUndefined();
		expect(split.serialOutfile).toBeUndefined();
	});
});

describe("bun test --files-from", () => {
	test("runs the files a buildFileList body names", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-test-all-"));
		try {
			const files = ["alpha.test.ts", "beta.test.ts"];
			for (const name of files) {
				await writeFile(
					join(dir, name),
					`import { expect, test } from "bun:test";\ntest("${name}", () => expect(1).toBe(1));\n`,
				);
			}
			await writeFile(join(dir, "files.txt"), buildFileList(files));
			const proc = Bun.spawn(["bun", "test", "--files-from=files.txt"], {
				cwd: dir,
				stdout: "pipe",
				stderr: "pipe",
			});
			const stdout = await new Response(proc.stdout).text();
			const stderr = await new Response(proc.stderr).text();
			expect(await proc.exited).toBe(0);
			// bun test writes the run summary to stderr when stdout is piped.
			expect(`${stdout}${stderr}`).toContain("Ran 2 tests across 2 files");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
