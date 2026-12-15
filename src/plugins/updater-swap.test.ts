/**
 * The swap state machine, driven with an injected filesystem so an interruption is a named rename
 * failure rather than a race with the process killer. The marker is the evidence a later run uses.
 */

import { describe, expect, test } from "bun:test";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DownloadResult } from "@/plugins/updater";
import {
	bundle,
	delivering,
	digestOf,
	executableOf,
	plugin,
	scratch,
	UPDATE_URL,
} from "@/plugins/updater-fake";
import {
	recoverSwap,
	replaceBundleWithRecovery,
	swapPaths,
	type SwapFs,
} from "@/plugins/updater-swap";

const APP = "/Apps/Notes.app";
const BACKUP = `${APP}.old`;
const SOURCE = "/Apps/Notes-new.app";
const MARKER = "Contents/marker.txt";

function fakeFs(files: Record<string, string>, failRenames: number[] = []) {
	const state = new Map(Object.entries(files));
	const log: string[] = [];
	let renames = 0;
	const fs: SwapFs = {
		realpath: async (path) => path,
		rename: async (from, to) => {
			renames += 1;
			log.push(`rename:${from}:${to}`);
			if (failRenames.includes(renames)) throw new Error("injected rename failure");
			for (const [key, value] of [...state]) {
				if (key === from || key.startsWith(`${from}/`)) {
					state.delete(key);
					state.set(key.replace(from, to), value);
				}
			}
		},
		remove: async (path) => {
			log.push(`remove:${path}`);
			for (const key of [...state.keys()]) {
				if (key === path || key.startsWith(`${path}/`)) state.delete(key);
			}
		},
		read: async (path) => state.get(path) ?? "",
		write: async (path, data) => {
			state.set(path, data);
		},
		exists: async (path) =>
			[...state.keys()].some((key) => key === path || key.startsWith(`${path}/`)),
	};
	return { fs, state, log };
}

function record(stage: string): string {
	return JSON.stringify({ version: 1, appPath: APP, stage, backup: BACKUP });
}

function beforeSwap(): Record<string, string> {
	return {
		[`${APP}/${MARKER}`]: "current",
		[`${BACKUP}/${MARKER}`]: "previous",
		[`${SOURCE}/${MARKER}`]: "new",
	};
}

describe("finding 11: an interrupted swap recovers at startup", () => {
	test("a missing app parked at the stage is restored and the marker cleared", async () => {
		const { marker, stage } = swapPaths(APP);
		const { fs, state } = fakeFs({
			[`${stage}/${MARKER}`]: "current",
			[marker]: record(stage),
		});
		expect(await recoverSwap(fs, APP)).toMatchObject({ action: "restored", appPath: APP });
		expect(state.get(`${APP}/${MARKER}`)).toBe("current");
		expect(state.has(marker)).toBe(false);
		expect([...state.keys()].some((key) => key.startsWith(stage))).toBe(false);
	});

	test("a landed swap with the old copy still parked finishes the bookkeeping", async () => {
		const { marker, stage } = swapPaths(APP);
		const { fs, state } = fakeFs({
			[`${APP}/${MARKER}`]: "new",
			[`${BACKUP}/${MARKER}`]: "previous",
			[`${stage}/${MARKER}`]: "current",
			[marker]: record(stage),
		});
		expect(await recoverSwap(fs, APP)).toMatchObject({ action: "completed" });
		expect(state.get(`${APP}/${MARKER}`)).toBe("new");
		expect(state.get(`${BACKUP}/${MARKER}`)).toBe("current");
		expect(state.has(marker)).toBe(false);
	});

	test("no marker means there was no interruption", async () => {
		const { fs } = fakeFs(beforeSwap());
		expect(await recoverSwap(fs, APP)).toMatchObject({ action: "none" });
	});
});

describe("finding 11: plugin startup settles an interrupted swap", () => {
	test("install restores the parked bundle before swapping in the new one", async () => {
		const dir = await scratch();
		try {
			const appPath = await bundle(dir, "Notes.app", "current");
			const source = await bundle(dir, "Notes-new.app", "new");
			const { marker, stage } = swapPaths(appPath);
			// The process died after the first rename: the app is parked, the marker names it.
			await rename(appPath, stage);
			await writeFile(
				marker,
				JSON.stringify({ version: 1, appPath, stage, backup: `${appPath}.old` }),
			);
			const commands = plugin(delivering(source), {}, executableOf(appPath));
			const file = (await commands.download({
				url: UPDATE_URL,
				sha256: await digestOf(source),
			})) as DownloadResult;
			expect(await commands.install({ path: file.path, appPath })).toMatchObject({
				ok: true,
			});
			expect(await readFile(join(appPath, MARKER), "utf8")).toBe("new");
			expect(await readFile(join(`${appPath}.old`, MARKER), "utf8")).toBe("current");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});

describe("finding 11: a failed replacement never spends the backup it may need", () => {
	test("the earlier backup is untouched when the forward rename fails", async () => {
		const { marker, stage } = swapPaths(APP);
		const { fs, state, log } = fakeFs(beforeSwap(), [2]);
		await expect(replaceBundleWithRecovery(fs, SOURCE, APP, BACKUP)).rejects.toThrow();
		expect(state.get(`${APP}/${MARKER}`)).toBe("current");
		expect(state.get(`${BACKUP}/${MARKER}`)).toBe("previous");
		expect(log.includes(`remove:${BACKUP}`)).toBe(false);
		expect(state.has(marker)).toBe(false);
		expect(state.has(`${stage}/${MARKER}`)).toBe(false);
	});

	test("a failed rollback leaves the marker so the next run restores the app", async () => {
		const { marker, stage } = swapPaths(APP);
		const { fs, state } = fakeFs(beforeSwap(), [2, 3]);
		const error = await replaceBundleWithRecovery(fs, SOURCE, APP, BACKUP).catch(
			(cause: unknown) => cause,
		);
		expect(error).toMatchObject({ code: "rollback-failed" });
		expect(state.has(marker)).toBe(true);
		expect(state.get(`${stage}/${MARKER}`)).toBe("current");
		// A fresh run sees the same parked copy and finishes what this one could not.
		const restarted = fakeFs(Object.fromEntries(state), []);
		expect(await recoverSwap(restarted.fs, APP)).toMatchObject({ action: "restored" });
		expect(restarted.state.get(`${APP}/${MARKER}`)).toBe("current");
	});
});
