/**
 * A descendant that inherited no tracked handle used to survive `shell.kill`: the direct child died,
 * the `sleep` it started kept running beside the next dev start. POSIX now spawns in its own group
 * and signals the group; Windows needs a Job Object and is not proved here.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ALLOW, shellHarness } from "./shell-fixture";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

async function waitForPid(path: string): Promise<number> {
	const deadline = Date.now() + 4000;
	while (!existsSync(path)) {
		if (Date.now() > deadline) throw new Error("the descendant never wrote its pid");
		await sleep(10);
	}
	return Number((await readFile(path, "utf8")).trim());
}

async function gone(pid: number, budgetMs = 6000): Promise<boolean> {
	const deadline = Date.now() + budgetMs;
	for (;;) {
		try {
			process.kill(pid, 0);
		} catch {
			return true;
		}
		if (Date.now() > deadline) return false;
		await sleep(20);
	}
}

describe("shell.kill signals the process group", () => {
	test("a TERM-ignoring grandchild dies with its parent", async () => {
		const h = await shellHarness({ allow: [...ALLOW, "/bin/sh"] });
		const pidFile = join(h.root, "grandchild.pid");
		let pid = 0;
		try {
			const id = await h.id({
				program: "/bin/sh",
				args: [
					"-c",
					`(trap '' TERM; exec sleep 60) & echo $! > ${JSON.stringify(pidFile)}; echo ready; wait`,
				],
			});
			pid = await waitForPid(pidFile);
			expect(pid).toBeGreaterThan(0);
			await h.call("kill", { id });
			expect(await gone(pid)).toBe(true);
		} finally {
			if (pid > 0) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already gone after the group kill.
				}
			}
			await h.stop();
		}
	}, 15000);
});
