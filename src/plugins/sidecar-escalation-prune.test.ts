/**
 * The escalation path leaves a live-registry entry behind: a TERM-ignoring grandchild holds the
 * process group after the sidecar's main process exits, so `finish` keeps the record and the grace
 * timer ends the group with SIGKILL. Nothing then schedules the cleanup check, so `sidecar.list`
 * keeps reporting a sidecar whose whole group is gone. Every wait here is bounded and every real
 * process is killed by its recorded pid in `finally`.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSidecarPlugin } from "./sidecar";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

/** A main shell that dies on TERM, leaving a TERM-ignoring grandchild to hold the group. */
const daemonScript = (pidFile: string): string => {
	const tmp = `${pidFile}.tmp`;
	return `#!/bin/sh\n(trap '' TERM; exec sleep 60) &\necho $! > ${JSON.stringify(tmp)}\nmv ${JSON.stringify(tmp)} ${JSON.stringify(pidFile)}\nwhile :; do sleep 0.1; done\n`;
};

/** Poll a pid file, which is published by rename so its first appearance is complete. */
async function readPid(pidFile: string, budgetMs = 4000): Promise<number> {
	const deadline = Date.now() + budgetMs;
	while (!existsSync(pidFile)) {
		if (Date.now() > deadline) throw new Error("the daemon never published a grandchild pid");
		await sleep(5);
	}
	return Number((await readFile(pidFile, "utf8")).trim());
}

/** True when a pid has disappeared, polling on a bounded deadline. */
async function gone(pid: number, budgetMs = 4000): Promise<boolean> {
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

/** Wait for the registry to stop naming the given id, on a bounded deadline. */
async function pruned(plugin: ReturnType<typeof createSidecarPlugin>, id: string, budgetMs = 4000) {
	const ctx = { emit: () => {} };
	const deadline = Date.now() + budgetMs;
	for (;;) {
		const listed = await plugin.commands.list({}, ctx as never);
		if (!listed.ok || !listed.children.some((child) => child.id === id)) return true;
		if (Date.now() > deadline) return false;
		await sleep(20);
	}
}

describe("sidecar kill escalation prunes the registry", () => {
	test("a TERM-ignoring grandchild that dies on SIGKILL leaves no live sidecar", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-sidecar-escalation-"));
		const pidFile = join(dir, "grandchild.pid");
		await writeFile(join(dir, "tool"), daemonScript(pidFile), { mode: 0o755 });
		const plugin = createSidecarPlugin({ dir, names: ["tool"], killGraceMs: 100 });
		const ctx = { emit: () => {} };
		const spawned = await plugin.commands.spawn({ name: "tool" }, ctx as never);
		if (!spawned.ok) throw new Error(spawned.message);
		let grandchild = 0;
		try {
			grandchild = await readPid(pidFile);
			expect(grandchild).toBeGreaterThan(0);
			expect(await plugin.commands.kill({ id: spawned.id }, ctx as never)).toMatchObject({
				ok: true,
			});
			// The main shell exits on TERM, the grandchild survives to the grace timer's SIGKILL.
			expect(await gone(grandchild)).toBe(true);
			expect(await pruned(plugin, spawned.id)).toBe(true);
		} finally {
			for (const pid of [grandchild, spawned.pid]) {
				if (pid <= 0) continue;
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already gone: the normal path after a successful escalation.
				}
			}
			await rm(dir, { recursive: true, force: true });
		}
	}, 15000);
});
