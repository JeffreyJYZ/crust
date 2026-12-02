/**
 * The sidecar half of the POSIX process-group fix: a daemon's own descendant must not outlive
 * `sidecar.kill`. Windows is not proved here — it needs a Job Object.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSidecarPlugin } from "./sidecar";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

describe("sidecar.kill signals the process group", () => {
	test("a TERM-ignoring grandchild dies with the daemon", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-sidecar-group-"));
		const pidFile = join(dir, "grandchild.pid");
		let pid = 0;
		try {
			await writeFile(
				join(dir, "tool"),
				`#!/bin/sh\n(trap '' TERM; exec sleep 60) & echo $! > ${JSON.stringify(pidFile)}\nwhile :; do sleep 0.1; done\n`,
				{ mode: 0o755 },
			);
			const plugin = createSidecarPlugin({
				dir,
				names: ["tool"],
				killGraceMs: 100,
			});
			const ctx = { emit: () => {} };
			const spawned = await plugin.commands.spawn({ name: "tool" }, ctx as never);
			if (!spawned.ok) throw new Error(spawned.message);
			const deadline = Date.now() + 4000;
			while (!existsSync(pidFile)) {
				if (Date.now() > deadline) throw new Error("the daemon never wrote a pid");
				await sleep(10);
			}
			pid = Number((await readFile(pidFile, "utf8")).trim());
			expect(pid).toBeGreaterThan(0);
			expect(await plugin.commands.kill({ id: spawned.id }, ctx as never)).toMatchObject({
				ok: true,
			});
			const goneDeadline = Date.now() + 3000;
			let gone = false;
			while (Date.now() < goneDeadline) {
				try {
					process.kill(pid, 0);
				} catch {
					gone = true;
					break;
				}
				await sleep(20);
			}
			expect(gone).toBe(true);
		} finally {
			if (pid > 0) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already gone.
				}
			}
			await rm(dir, { recursive: true, force: true });
		}
	}, 15000);
});
