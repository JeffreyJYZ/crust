/**
 * Regressions for the bundle swap and the install claim. Both tests use only the public adapter
 * and plugin surface, so they run against the code before the fix and report the old numbers.
 */

import { describe, expect, test } from "bun:test";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";

import type { DownloadResult } from "@/plugins/updater";
import type { InstallInProgressFailure } from "@/plugins/updater-receipt";
import {
	bundle,
	delivering,
	digestOf,
	executableOf,
	plugin,
	scratch,
	UPDATE_URL,
} from "@/plugins/updater-fake";
import { nodeUpdaterAdapter } from "@/plugins/updater-node";

const MARKER = join("Contents", "marker.txt");

describe("finding 11: a failed replacement keeps the backup it may need", () => {
	test("the previous .old survives when the forward rename fails", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "current");
			const backup = await bundle(dir, "Notes.app.old", "previous");
			// The source sits inside the target. The first rename moves it away with the target,
			// so the forward rename fails with ENOENT: an interruption between the two renames.
			const source = join(appPath, "Contents", "Notes-new.app");
			await mkdir(source, { recursive: true });
			await expect(
				nodeUpdaterAdapter().replaceBundle(source, appPath, backup),
			).rejects.toBeDefined();
			// Before the fix the old backup was deleted first and then moved back to the app
			// path by the rollback, so nothing was left here. The number this pins is 1.
			const kept = await stat(backup)
				.then(() => true)
				.catch(() => false);
			expect(kept, "previous .old backup present after a failed replacement").toBe(true);
			expect(await readFile(join(backup, MARKER), "utf8")).toBe("previous");
			expect(await readFile(join(appPath, MARKER), "utf8")).toBe("current");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("finding 12: one verified receipt installs once", () => {
	test("two concurrent installs of one receipt reach replacement exactly once", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "old");
			const source = await bundle(dir, "Notes-new.app", "new");
			const digest = await digestOf(source);
			let replacements = 0;
			const slow = async () => {
				await Bun.sleep(10);
			};
			const adapter = delivering(source, {
				sha256: async () => {
					await slow();
					return digest;
				},
				replaceBundle: async () => {
					replacements += 1;
					await slow();
				},
			});
			const commands = plugin(adapter, {}, executableOf(appPath));
			const file = (await commands.download({
				url: UPDATE_URL,
				sha256: digest,
			})) as DownloadResult;
			const results = await Promise.all([
				commands.install({ path: file.path, appPath }),
				commands.install({ path: file.path, appPath }),
			]);
			// Before the fix both calls passed verification and both entered replaceBundle.
			expect(replacements).toBe(1);
			expect(results.filter((result) => result.ok)).toHaveLength(1);
			const refused = results.find((result) => !result.ok) as
				InstallInProgressFailure | undefined;
			expect(refused?.code).toBe("install-in-progress");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("a refused install releases the claim so a retry can install", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "old");
			const source = await bundle(dir, "Notes-new.app", "new");
			const digest = await digestOf(source);
			let hashes = 0;
			let replacements = 0;
			const adapter = delivering(source, {
				sha256: async () => {
					hashes += 1;
					return hashes === 2 ? "0".repeat(64) : digest;
				},
				replaceBundle: async () => {
					replacements += 1;
				},
			});
			const commands = plugin(adapter, {}, executableOf(appPath));
			const file = (await commands.download({
				url: UPDATE_URL,
				sha256: digest,
			})) as DownloadResult;
			expect((await commands.install({ path: file.path, appPath })).ok).toBe(false);
			expect((await commands.install({ path: file.path, appPath })).ok).toBe(true);
			expect(replacements).toBe(1);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
