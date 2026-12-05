/**
 * The slow-writer case for `shell.output`: a descendant that flushes slower than the quiet window
 * must keep every row. Kept apart from `shell-output.test.ts`, which is at the repo's 200-line cap,
 * and split by responsibility rather than by trimming the reproduction.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { OutputOutcome } from "./shell";
import { ALLOW, shellHarness } from "./shell-fixture";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

// Ten rows keeps the slowest gap (200 ms) inside the harness's own 4 s exit budget.
const rowCount = 10;

describe("a descendant writing slower than the quiet window", () => {
	test("keeps every row at 50, 150 and 200 ms gaps", async () => {
		// The window was armed from the start, so a writer flushing every 150 ms was declared idle
		// after its first row and the reader was cancelled: 1 of 20 rows survived. A silent pipe
		// before the direct child exits is a live process, not a descendant holding the pipe, so no
		// deadline may apply while it runs, and the post-exit window must outlast a real flush.
		for (const gap of [50, 150, 200]) {
			const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
			const pidFile = join(h.root, `writer-${gap}.pid`);
			try {
				const id = await h.id({
					program: "/bin/sh",
					args: [
						"-c",
						`(for i in $(seq 1 ${rowCount}); do echo row-$i; sleep ${gap / 1000}; done) & echo $! > ${JSON.stringify(pidFile)}; exit 0`,
					],
				});
				const out = await Promise.race([h.settled(id), sleep(8000).then(() => undefined)]);
				expect(out).not.toBeUndefined();
				const kept = (out as Extract<OutputOutcome, { ok: true }>).stdout.split("\n");
				expect(kept).toHaveLength(rowCount);
				expect(kept[0]).toBe("row-1");
				expect(kept.at(-1)).toBe(`row-${rowCount}`);
			} finally {
				if (existsSync(pidFile)) {
					const pid = Number((await readFile(pidFile, "utf8")).trim());
					if (Number.isInteger(pid) && pid > 0) {
						try {
							process.kill(pid, "SIGKILL");
						} catch {
							// Already gone.
						}
					}
				}
				await h.stop();
			}
		}
	}, 30000);

	test("a descendant still writing past the old 2 s ceiling keeps every row", async () => {
		// 150 ms × 14 rows = 2.1 s, just past the removed 2 s ceiling. The old code truncated at
		// 2012 ms and kept 13 of 20, so the ceiling, not the quiet window, was the deciding number;
		// any run that keeps all 14 rows proves the ceiling no longer decides. 14 rows is the
		// smallest count that still exceeds 2 s at this flush interval, so the case stays short
		// without weakening what it proves.
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"], outputTimeoutMs: 10000 });
		const pidFile = join(h.root, "long-writer.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: [
					"-c",
					`(for i in $(seq 1 14); do echo l-$i; sleep 0.15; done) & echo $! > ${JSON.stringify(pidFile)}; exit 0`,
				],
			});
			const out = await Promise.race([h.settled(id), sleep(6000).then(() => undefined)]);
			expect(out).not.toBeUndefined();
			const kept = (out as Extract<OutputOutcome, { ok: true }>).stdout.split("\n");
			expect(kept).toHaveLength(14);
			expect(kept.at(-1)).toBe("l-14");
		} finally {
			if (existsSync(pidFile)) {
				const pid = Number((await readFile(pidFile, "utf8")).trim());
				if (Number.isInteger(pid) && pid > 0) {
					try {
						process.kill(pid, "SIGKILL");
					} catch {
						// Already gone.
					}
				}
			}
			await h.stop();
		}
	}, 30000);
});
