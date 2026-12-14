/**
 * Discovery's error half: a missing directory is the optional case, an unreadable one is the
 * project's failure and must be named. `load.test.ts` carries the happy path and the absent dir so
 * neither suite passes the 200-line cap.
 */
import { describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadExtensions, resolveExtensionFiles } from "./load.ts";

describe("discovery errors", () => {
	test("an unreadable directory refuses, naming the path and the code", async () => {
		if (process.getuid?.() === 0) {
			console.log("skipped: running as root, which reads a mode-000 directory");
			return;
		}
		const dir = await mkdtemp(join(tmpdir(), "crust-extensions-locked-"));
		const locked = join(dir, "locked");
		await mkdir(locked);
		await chmod(locked, 0o000);
		try {
			const error = await loadExtensions({ dir: locked }).then(
				() => undefined,
				(caught: unknown) => caught,
			);
			expect(error).toBeInstanceOf(Error);
			const text = error instanceof Error ? error.message : String(error);
			expect(text).toContain(locked);
			expect(text).toContain("EACCES");

			// The build path calls resolveExtensionFiles directly, so it refuses the same way.
			const direct = await resolveExtensionFiles({ dir: locked }).then(
				() => undefined,
				(caught: unknown) => caught,
			);
			expect(direct instanceof Error ? direct.message : String(direct)).toBe(text);
		} finally {
			await chmod(locked, 0o755);
			await rm(dir, { recursive: true, force: true });
		}
	});
});
