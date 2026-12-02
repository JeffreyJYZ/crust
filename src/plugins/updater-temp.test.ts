/**
 * S10: the receipt registry bounds a *live* process, not a dead one.
 *
 * `updater-receipt.ts` caps 8 outstanding downloads, evicts the oldest with its temp dirs, and
 * disposes the rest on `beforeExit`. A SIGKILL or a segfault runs none of that, so the
 * `crust-update-`/`crust-extract-` dirs survive in `tmpdir()`. The sweep is the bound a crash
 * cannot skip: it is narrow (this plugin's prefixes only) and timid (older than a day), so it can
 * never take a dir a concurrently running download just made.
 */

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MAX_TEMP_AGE_MS, staleTempDirs, sweepTempDirs } from "@/plugins/updater-temp";

/** A scratch tmpdir with one stale updater dir, one fresh one, and one foreign dir. */
async function layout(): Promise<{
	root: string;
	stale: string;
	fresh: string;
	foreign: string;
	now: number;
}> {
	const root = await mkdtemp(join(tmpdir(), "crust-temp-sweep-"));
	const stale = join(root, "crust-update-stale");
	const fresh = join(root, "crust-update-fresh");
	const foreign = join(root, "unrelated-dir");
	await mkdir(stale);
	await mkdir(fresh);
	await mkdir(foreign);
	const now = Date.now();
	const old = (now - MAX_TEMP_AGE_MS - 60_000) / 1000;
	await utimes(stale, old, old);
	await utimes(foreign, old, old);
	return { root, stale, fresh, foreign, now };
}

describe("a crash leaves temp dirs; the sweep bounds them", () => {
	test("only a stale, plugin-prefixed directory is selected", async () => {
		const { root, stale, fresh, foreign, now } = await layout();
		try {
			const found = await staleTempDirs(root, now);
			expect(found).toEqual([stale]);
			expect(found).not.toContain(fresh);
			expect(found).not.toContain(foreign);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("the sweep removes them and leaves everything else in place", async () => {
		const { root, stale, fresh, foreign, now } = await layout();
		try {
			const removed = await sweepTempDirs(root, now);
			expect(removed).toEqual([stale]);
			expect(await stat(stale).catch(() => undefined)).toBeUndefined();
			// A dir younger than the age bound may belong to a running download.
			expect((await stat(fresh)).isDirectory()).toBe(true);
			expect((await stat(foreign)).isDirectory()).toBe(true);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("a missing tmpdir is not an error", async () => {
		const root = join(tmpdir(), "crust-temp-absent-does-not-exist");
		expect(await staleTempDirs(root, Date.now())).toEqual([]);
	});

	test("every prefix updater-node creates is covered", async () => {
		const { root, now } = await layout();
		try {
			for (const name of ["crust-update-a", "crust-extract-b"]) {
				const dir = join(root, name);
				await mkdir(dir);
				const old = (now - MAX_TEMP_AGE_MS - 60_000) / 1000;
				await utimes(dir, old, old);
			}
			const found = await staleTempDirs(root, now);
			expect(found).toContain(join(root, "crust-update-a"));
			expect(found).toContain(join(root, "crust-extract-b"));
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
