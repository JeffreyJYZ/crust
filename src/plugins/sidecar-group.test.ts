/**
 * The sidecar half of the POSIX process-group fix: a daemon's own descendant must not outlive
 * `sidecar.kill`. Windows is not proved here, it needs a Job Object.
 *
 * The grandchild pid reaches this test through a pid file the daemon publishes by writing a
 * temp file beside the final path and renaming it into place. The old publication, a direct
 * `echo $! > pidfile`, created the final path before its content arrived, so a reader polling
 * for existence read an empty file (`Number("")` is 0) under load in CI.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSidecarPlugin } from "./sidecar";

const sleep = (ms: number): Promise<void> => Bun.sleep(ms);

/** The temp name the daemon publishes through: beside the pid file, never the pid file itself. */
const tmpPidFile = (pidFile: string): string => `${pidFile}.tmp`;

/**
 * A daemon whose TERM-ignoring grandchild's pid is published by writing a temp file beside
 * the final path and renaming it into place, so the final path only ever appears complete.
 * `publishDelayMs` widens the gap between the temp write and the rename, which is what lets
 * a reader prove the final path stayed absent while the temp file existed.
 */
function daemonScript(pidFile: string, publishDelayMs = 0): string {
	const tmpFile = tmpPidFile(pidFile);
	const pause = publishDelayMs > 0 ? `sleep ${(publishDelayMs / 1000).toFixed(3)}\n` : "";
	return `#!/bin/sh\n(trap '' TERM; exec sleep 60) &\ngrandchild=$!\necho $grandchild > ${JSON.stringify(tmpFile)}\n${pause}mv ${JSON.stringify(tmpFile)} ${JSON.stringify(pidFile)}\nwhile :; do sleep 0.1; done\n`;
}

/**
 * Read a pid file at the first poll that sees its path, with no retry and no wait for content:
 * the reader shape that failed in CI (an empty read, `Received: 0`) when appearance did not
 * mean completeness. Also records whether the temp file was ever seen while the final path
 * was still absent, which a temp-plus-rename publication guarantees and a direct write cannot.
 */
async function readPidAtAppearance(
	pidFile: string,
	tmpFile: string,
): Promise<{ pid: number; text: string; tmpBeforeFinal: boolean }> {
	const deadline = Date.now() + 4000;
	let tmpBeforeFinal = false;
	while (!existsSync(pidFile)) {
		if (existsSync(tmpFile) && !existsSync(pidFile)) tmpBeforeFinal = true;
		if (Date.now() > deadline) throw new Error("the daemon never published a pid");
		await sleep(1);
	}
	const text = await readFile(pidFile, "utf8");
	return { pid: Number(text.trim()), text, tmpBeforeFinal };
}

/** Poll for a pid to disappear; the pid is a real grandchild, so gone means the group kill landed. */
async function waitUntilGone(pid: number, budgetMs = 3000): Promise<boolean> {
	const deadline = Date.now() + budgetMs;
	while (Date.now() < deadline) {
		try {
			process.kill(pid, 0);
		} catch {
			return true;
		}
		await sleep(20);
	}
	return false;
}

/** Write the daemon into `dir`, spawn it through the sidecar plugin, and answer the spawn. */
async function spawnDaemon(dir: string, pidFile: string, publishDelayMs = 0) {
	await writeFile(join(dir, "tool"), daemonScript(pidFile, publishDelayMs), { mode: 0o755 });
	const plugin = createSidecarPlugin({
		dir,
		names: ["tool"],
		killGraceMs: 100,
	});
	const ctx = { emit: () => {} };
	const spawned = await plugin.commands.spawn({ name: "tool" }, ctx as never);
	if (!spawned.ok) throw new Error(spawned.message);
	return { plugin, spawned, ctx };
}

describe("sidecar.kill signals the process group", () => {
	test("a TERM-ignoring grandchild dies with the daemon", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-sidecar-group-"));
		const pidFile = join(dir, "grandchild.pid");
		let pid = 0;
		try {
			const { plugin, spawned, ctx } = await spawnDaemon(dir, pidFile);
			pid = (await readPidAtAppearance(pidFile, tmpPidFile(pidFile))).pid;
			expect(pid).toBeGreaterThan(0);
			expect(await plugin.commands.kill({ id: spawned.id }, ctx as never)).toMatchObject({
				ok: true,
			});
			expect(await waitUntilGone(pid)).toBe(true);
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

describe("pid publication is atomic", () => {
	test("a reader at first appearance sees a complete pid, never the temp path as the final one", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-sidecar-pid-atomic-"));
		const pidFile = join(dir, "grandchild.pid");
		let pid = 0;
		try {
			// The 300ms gap between the temp write and the rename is the race window: a direct
			// write to the final path would be observable empty inside it, a rename is not there
			// at all until the content is complete.
			const { plugin, spawned, ctx } = await spawnDaemon(dir, pidFile, 300);
			const seen = await readPidAtAppearance(pidFile, tmpPidFile(pidFile));
			pid = seen.pid;
			expect(seen.tmpBeforeFinal).toBe(true);
			expect(seen.text).toMatch(/^[1-9]\d*\n$/);
			expect(pid).toBeGreaterThan(0);
			expect(await plugin.commands.kill({ id: spawned.id }, ctx as never)).toMatchObject({
				ok: true,
			});
			expect(await waitUntilGone(pid)).toBe(true);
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

	test("the same reader catches a writer that publishes in two steps", async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-sidecar-pid-twostep-"));
		const pidFile = join(dir, "grandchild.pid");
		try {
			const script = join(dir, "writer");
			await writeFile(
				script,
				`#!/bin/sh\n: > ${JSON.stringify(pidFile)}\nsleep 0.3\necho 4242 > ${JSON.stringify(pidFile)}\n`,
				{ mode: 0o755 },
			);
			const reading = readPidAtAppearance(pidFile, tmpPidFile(pidFile));
			const writer = Bun.spawn({
				cmd: [script],
				stdin: "ignore",
				stdout: "ignore",
				stderr: "ignore",
			});
			const seen = await reading;
			await writer.exited;
			// A two-step writer creates the final path empty and fills it later, so the first
			// read is "" and the pid is 0: the CI failure, caught here instead of papered over
			// with a retry in the reader.
			expect(seen.tmpBeforeFinal).toBe(false);
			expect(seen.text).toBe("");
			expect(seen.pid).toBe(0);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}, 15000);
});
