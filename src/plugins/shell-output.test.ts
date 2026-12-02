/**
 * The defect: `shell.output()` awaited both drains after the child exited. A background descendant
 * inherits the pipes, EOF never arrives, and the page's call never settles — even though the direct
 * child's output is already in the line ring.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { OutputOutcome } from "./shell";
import { ALLOW, shellHarness } from "./shell-fixture";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

describe("shell.output with an inherited pipe", () => {
	test("settles with the direct child's bytes while a descendant still holds stdout", async () => {
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "descendant.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: ["-c", `echo ready; sleep 3 & echo $! > ${JSON.stringify(pidFile)}`],
			});
			// The deadline belongs to the implementation; this race only fails the test if it hangs.
			const out = await Promise.race([h.settled(id), sleep(2000).then(() => undefined)]);
			expect(out).not.toBeUndefined();
			expect((out as Extract<OutputOutcome, { ok: true }>).stdout).toBe("ready");
			expect((out as Extract<OutputOutcome, { ok: true }>).exitCode).toBe(0);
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
	}, 10000);

	test("a large buffered write is complete when a descendant holds the pipe", async () => {
		// 400 lines of 700 bytes exceed a pipe buffer and any single read, but stay inside the ring's
		// 500-line / 8192-character bounds so `output()` can be compared byte for byte.
		const lines = 400;
		const width = 700;
		const expected = Array.from({ length: lines }, () => "A".repeat(width)).join("\n");
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "descendant-big.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: [
					"-c",
					`sleep 3 & echo $! > ${JSON.stringify(pidFile)}; exec awk 'BEGIN { for (i = 0; i < ${lines}; i++) { for (j = 0; j < ${width}; j++) printf "A"; printf "\\n" } }'`,
				],
			});
			const out = await Promise.race([h.settled(id), sleep(4000).then(() => undefined)]);
			expect(out).not.toBeUndefined();
			const result = out as Extract<OutputOutcome, { ok: true }>;
			expect(Buffer.byteLength(result.stdout)).toBe(Buffer.byteLength(expected));
			expect(result.stdout).toBe(expected);
			expect(result.exitCode).toBe(0);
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
	}, 15000);

	test("a large write without a trailing newline is complete when the pipe stays open", async () => {
		// The last 700 bytes sit in the reader's partial line; EOF never arrives, so the quiet
		// settle must flush them or the answer silently loses the tail.
		const lines = 400;
		const width = 700;
		const expected = Array.from({ length: lines }, () => "A".repeat(width)).join("\n");
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "descendant-tail.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: [
					"-c",
					`sleep 3 & echo $! > ${JSON.stringify(pidFile)}; exec awk 'BEGIN { for (i = 0; i < ${lines}; i++) { for (j = 0; j < ${width}; j++) printf "A"; if (i < ${lines - 1}) printf "\\n" } }'`,
				],
			});
			const out = await Promise.race([h.settled(id), sleep(4000).then(() => undefined)]);
			expect(out).not.toBeUndefined();
			const result = out as Extract<OutputOutcome, { ok: true }>;
			expect(Buffer.byteLength(result.stdout)).toBe(Buffer.byteLength(expected));
			expect(result.stdout).toBe(expected);
			expect(result.exitCode).toBe(0);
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
	}, 15000);

	test("a descendant that keeps writing still settles output at the drain ceiling", async () => {
		const h = await shellHarness({
			allow: [...ALLOW, "/bin/sh"],
			drainCeilingMs: 300,
		});
		const pidFile = join(h.root, "writer.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: [
					"-c",
					`(while :; do echo tick; sleep 0.1; done) & echo $! > ${JSON.stringify(pidFile)}; echo ready; exit 0`,
				],
			});
			const out = await Promise.race([h.settled(id), sleep(2500).then(() => undefined)]);
			expect(out).not.toBeUndefined();
			const result = out as Extract<OutputOutcome, { ok: true }>;
			expect(result.stdout).toContain("ready");
			expect(result.stdout).toContain("tick");
			expect(result.exitCode).toBe(0);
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
	}, 10000);
});
