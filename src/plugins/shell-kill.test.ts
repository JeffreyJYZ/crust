/**
 * The defect: `shell.kill()` sent one `SIGTERM` and left the record alone, so a child that trapped the
 * signal stayed live and listed forever. This builds on the shutdown reap case in `shell-reap.test.ts`
 * and applies the same stubborn child to the page-facing `kill` call.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { KillOutcome, ListOutcome } from "./shell";
import { ALLOW, shellHarness } from "./shell-fixture";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

/** Poll for a pid to disappear; a zombie is reaped by the kernel's orphan handling shortly after. */
async function gone(pid: number, budgetMs: number): Promise<boolean> {
	const deadline = Date.now() + budgetMs;
	for (;;) {
		try {
			process.kill(pid, 0);
		} catch {
			return true;
		}
		if (Date.now() > deadline) return false;
		await sleep(10);
	}
}

describe("shell.kill escalation", () => {
	test("a SIGTERM-ignoring child is killed and unlisted when kill() returns", async () => {
		// Same shape as the shutdown case: trap TERM then exec, so the ignored disposition survives exec.
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "child.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: ["-c", `echo $$ > ${JSON.stringify(pidFile)}; trap '' TERM; exec sleep 30`],
			});
			const fileDeadline = Date.now() + 3000;
			while (!existsSync(pidFile) && Date.now() < fileDeadline) await sleep(10);
			expect(existsSync(pidFile)).toBe(true);
			const pid = Number((await readFile(pidFile, "utf8")).trim());
			expect(pid).toBeGreaterThan(0);

			expect(await h.call<KillOutcome>("kill", { id })).toEqual({
				ok: true,
				killed: true,
				id,
			});
			expect(await gone(pid, 5000)).toBe(true);
			expect(await h.call<ListOutcome>("list", {})).toEqual({
				ok: true,
				ids: [],
			});
			expect((await h.settled(id)).signal).toBe("SIGKILL");
		} finally {
			await h.stop();
		}
	}, 15000);

	test("kill reaches the group after the leader has exited", async () => {
		// `sh -c 'daemon &'` exits immediately, so the direct child was finished and `kill`
		// short-circuited to `killed: false` while the daemon kept running. The group is what kill
		// owns, so it consults `groupAlive` rather than the leader alone.
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "daemon.pid");
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: ["-c", `(sleep 30 & echo $! > ${JSON.stringify(pidFile)}); exit 0`],
			});
			const fileDeadline = Date.now() + 3000;
			while (!existsSync(pidFile) && Date.now() < fileDeadline) await sleep(10);
			expect(existsSync(pidFile)).toBe(true);
			const pid = Number((await readFile(pidFile, "utf8")).trim());
			expect(pid).toBeGreaterThan(0);
			// The leader is already gone; only the grandchild holds the group.
			const out = await h.settled(id);
			expect(out.exitCode).toBe(0);

			expect(await h.call<KillOutcome>("kill", { id })).toEqual({
				ok: true,
				killed: true,
				id,
			});
			expect(await gone(pid, 5000)).toBe(true);
		} finally {
			await h.stop();
		}
	}, 15000);
});
