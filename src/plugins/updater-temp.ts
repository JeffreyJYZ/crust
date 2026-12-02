/**
 * S10: a killed process leaves its download and extraction temp dirs behind.
 *
 * `updater-receipt.ts` caps the *live* process (8 outstanding, evicted with their dirs) and cleans up
 * on `beforeExit`, but `beforeExit` does not run on SIGKILL or a segfault. Those dirs live under
 * `tmpdir()` with the `crust-update-` and `crust-extract-` prefixes, so the OS reclaims them
 * eventually — but "eventually" outlives a machine that downloads a lot of updates.
 *
 * A startup sweep bounds what a crash leaves: only directories carrying this plugin's own prefixes,
 * only when older than `MAX_TEMP_AGE_MS`. The age bound is what keeps a sweep from deleting a dir a
 * *concurrently running* instance created a second ago.
 */

import { readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The prefixes `updater-node.ts` creates; nothing else under `tmpdir()` is ever considered. */
export const TEMP_PREFIXES = ["crust-update-", "crust-extract-"] as const;

/**
 * How old a stale dir must be before a sweep may take it. A live download's dir is seconds old, and
 * a second process may be mid-download while this one starts, so the sweep is deliberately timid.
 */
export const MAX_TEMP_AGE_MS = 24 * 60 * 60 * 1000;

/** The stale updater temp dirs under `root`, judged by the prefixes above and the age bound. */
export async function staleTempDirs(
	root: string = tmpdir(),
	now: number = Date.now(),
): Promise<string[]> {
	const names = await readdir(root).catch(() => [] as string[]);
	const stale: string[] = [];
	for (const name of names) {
		if (!TEMP_PREFIXES.some((prefix) => name.startsWith(prefix))) continue;
		const full = join(root, name);
		const info = await stat(full).catch(() => undefined);
		if (info?.isDirectory() !== true) continue;
		if (now - info.mtimeMs < MAX_TEMP_AGE_MS) continue;
		stale.push(full);
	}
	return stale;
}

/**
 * Remove what a previous killed process left. Never throws: a sweep that cannot delete one dir must
 * not stop an app from starting, and every covered dir is disposable by construction.
 */
export async function sweepTempDirs(
	root: string = tmpdir(),
	now: number = Date.now(),
): Promise<string[]> {
	const stale = await staleTempDirs(root, now);
	for (const dir of stale) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
	return stale;
}
