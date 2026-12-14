/**
 * Cross-process vault safety. Two independent Bun processes each set 50 keys in one vault; after
 * both exit a fresh open must see all 100. Before the fix, the in-process promise queue did not
 * span processes, so the two atomic renames clobbered each other and roughly 35 of 100 survived.
 */

import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { STORE_FILE } from "@/plugins/stronghold";
import { caller, opened, scratch } from "./stronghold-fixture.ts";

const WORKER = join(process.cwd(), "src", "plugins", "stronghold-proc-worker.ts");

describe("stronghold across processes", () => {
	test("two processes setting 50 keys each leave 100 keys in the vault", async () => {
		const root = await scratch();
		try {
			const p1 = Bun.spawn(["bun", "run", WORKER, root, "pw", "0"], {
				stdout: "pipe",
				stderr: "pipe",
			});
			const p2 = Bun.spawn(["bun", "run", WORKER, root, "pw", "50"], {
				stdout: "pipe",
				stderr: "pipe",
			});
			const [e1, e2] = await Promise.all([p1.exited, p2.exited]);
			if (e1 !== 0 || e2 !== 0) {
				const err1 = await new Response(p1.stderr).text();
				const err2 = await new Response(p2.stderr).text();
				throw new Error(`worker failed: ${e1} ${err1} | ${e2} ${err2}`);
			}
			const witness = await opened(root);
			const result = (await witness("keys")) as { ok: boolean; keys: string[] };
			expect(result.ok).toBe(true);
			expect(result.keys).toHaveLength(100);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
		// Two real child processes and 100 sealed keys: the work is deliberate, so the budget is
		// stated rather than inherited. Bun's 5 s default measured a loaded host, not the vault.
	}, 120_000);
});

describe("file lock takeover and timeout", () => {
	test("a stale lock left by a dead pid is taken over", async () => {
		const root = await scratch();
		try {
			const { mkdir } = await import("node:fs/promises");
			await mkdir(root, { recursive: true });
			const file = join(root, STORE_FILE);
			const { writeFile } = await import("node:fs/promises");
			await writeFile(`${file}.lock`, "999999\n");
			const { withFileLock } = await import("./file-lock.ts");
			let ran = false;
			await withFileLock(file, async () => {
				ran = true;
			});
			expect(ran).toBe(true);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a lock held by a live pid fails with a typed error after the wait", async () => {
		const root = await scratch();
		try {
			const { mkdir, writeFile } = await import("node:fs/promises");
			await mkdir(root, { recursive: true });
			const file = join(root, STORE_FILE);
			const { withFileLock } = await import("./file-lock.ts");
			await writeFile(`${file}.lock`, "1\n");
			let thrown: unknown;
			try {
				await withFileLock(file, async () => {}, { timeoutMs: 50 });
			} catch (error) {
				thrown = error;
			}
			// clean up the foreign lock
			const { unlinkSync } = await import("node:fs");
			try {
				unlinkSync(`${file}.lock`);
			} catch {
				// already gone
			}
			expect(thrown).toBeInstanceOf(Error);
			expect((thrown as { code?: string }).code).toBe("lock-timeout");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
