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
import { ALLOW, type ShellHarness, shellHarness } from "./shell-fixture";

// Ten rows at 200 ms keeps the writer under 2 s, so the deadline below is several times the work.
const rowCount = 10;

/**
 * Poll `output` until it holds every expected row, and answer the last ring either way. A window
 * settle ends only the wait, not the stream, so a runner that stalls the consumer past the quiet
 * window delays these rows instead of losing them; asserting on the first answer would read a
 * partial buffer. The deadline is the only bound, and the happy path returns as soon as the rows
 * exist, so no fixed delay is paid on a healthy run.
 */
async function rowsOf(
	h: ShellHarness,
	id: string,
	expected: number,
	deadlineMs: number,
): Promise<string[]> {
	const deadline = Date.now() + deadlineMs;
	let kept: string[] = [];
	while (Date.now() < deadline) {
		const out = await h.call<OutputOutcome>("output", { id, timeoutMs: 100 });
		if (!out.ok) throw new Error(out.message);
		kept = out.stdout === "" ? [] : out.stdout.split("\n");
		if (kept.length >= expected) break;
		await Bun.sleep(10);
	}
	return kept;
}

/** Kill the writer a failed iteration left behind, then drop the harness root. */
async function cleanup(pidFile: string, h: ShellHarness): Promise<void> {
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
				const kept = await rowsOf(h, id, rowCount, 8000);
				expect(kept).toHaveLength(rowCount);
				expect(kept[0]).toBe("row-1");
				expect(kept.at(-1)).toBe(`row-${rowCount}`);
			} finally {
				await cleanup(pidFile, h);
			}
		}
	}, 30000);

	test("a descendant still writing past the old 2 s ceiling keeps every row", async () => {
		// 150 ms × 14 rows = 2.1 s, just past the removed 2 s ceiling. The old code truncated at
		// 2012 ms and kept 13 of 20, so the ceiling, not the quiet window, was the deciding number;
		// any run that keeps all 14 rows proves the ceiling no longer decides. 14 rows is the
		// smallest count that still exceeds 2 s at this flush interval, so the case stays short
		// without weakening what it proves.
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "long-writer.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: [
					"-c",
					`(for i in $(seq 1 14); do echo l-$i; sleep 0.15; done) & echo $! > ${JSON.stringify(pidFile)}; exit 0`,
				],
			});
			const kept = await rowsOf(h, id, 14, 8000);
			expect(kept).toHaveLength(14);
			expect(kept.at(-1)).toBe("l-14");
		} finally {
			await cleanup(pidFile, h);
		}
	}, 30000);
});
