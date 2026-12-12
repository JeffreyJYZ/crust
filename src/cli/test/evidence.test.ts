/**
 * The per-run evidence directory, on a real temp filesystem: the streams are
 * the supervisor's own files, so writing them for real is the test.
 */
import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEvidenceRun, evidenceDirName } from "./evidence.ts";

describe("evidence directory", () => {
	test("the evidence directory holds the manifest plus the three streams", async () => {
		const root = await mkdtemp(join(tmpdir(), "crust-test-evidence-"));
		try {
			const source = join(root, "source-app.jsonl");
			await writeFile(source, '{"event":"app.start"}\n', "utf8");
			const run = await createEvidenceRun(root, {
				now: new Date(2026, 11, 12, 14, 30, 22),
				pid: 4182,
			});
			expect(run.dir.endsWith(join(".crust", "test", "2026-12-12_14-30-22-4182"))).toBe(true);
			expect(evidenceDirName(new Date(2026, 11, 12, 14, 30, 22), 4182)).toBe(
				"2026-12-12_14-30-22-4182",
			);
			await run.append("testStdout", "test hello\n");
			await run.append("testStderr", "test warn\n");
			await run.append("runtimeStderr", "runtime ready\n");
			expect(await run.copy("appLog", source)).toBe(true);
			expect(await run.copy("appLog", join(root, "missing.jsonl"))).toBe(false);
			await run.writeManifest({
				command: "test",
				startedAt: "2026-12-12T06:30:22.000Z",
				endedAt: "2026-12-12T06:30:25.000Z",
				exitCode: 0,
				activation: "never",
				space: "own",
				testFile: "test.ts",
				pids: { supervisor: 4182, runtime: 4101, test: 4102 },
			});
			await run.done();
			const files = await readdir(run.dir);
			for (const name of [
				"manifest.json",
				"test.stdout.log",
				"test.stderr.log",
				"runtime.stderr.log",
				"app.jsonl",
			]) {
				expect(files, name).toContain(name);
			}
			expect(await readFile(join(run.dir, "test.stdout.log"), "utf8")).toContain(
				"test hello",
			);
			expect(await readFile(join(run.dir, "test.stderr.log"), "utf8")).toContain("test warn");
			expect(await readFile(join(run.dir, "runtime.stderr.log"), "utf8")).toContain(
				"runtime ready",
			);
			expect(await readFile(join(run.dir, "app.jsonl"), "utf8")).toContain("app.start");
			const manifest = JSON.parse(
				await readFile(join(run.dir, "manifest.json"), "utf8"),
			) as Record<string, unknown>;
			expect(manifest.command).toBe("test");
			expect(manifest.exitCode).toBe(0);
			expect(manifest.activation).toBe("never");
			expect(manifest.space).toBe("own");
			expect(manifest.pids).toEqual({ supervisor: 4182, runtime: 4101, test: 4102 });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
