/**
 * The bundle swap's crash record. Renaming one path is atomic, but parking the old bundle and
 * putting the new one in its place takes two renames, so a marker written before the first one
 * records where the old copy went. A later run finishes or undoes that swap from the record
 * instead of leaving the app absent from its normal path.
 */

import { readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";

import { UpdaterAdapterError } from "./updater-args";

/** The filesystem operations the swap needs, so a test can fail one rename without a real crash. */
export interface SwapFs {
	realpath(path: string): Promise<string>;
	rename(from: string, to: string): Promise<void>;
	remove(path: string): Promise<void>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
	exists(path: string): Promise<boolean>;
}

export const swapFs: SwapFs = {
	realpath: async (path) => await realpath(path),
	rename: async (from, to) => {
		await rename(from, to);
	},
	remove: async (path) => {
		await rm(path, { recursive: true, force: true });
	},
	read: async (path) => await readFile(path, "utf8"),
	write: async (path, data) => {
		await writeFile(path, data, "utf8");
	},
	exists: async (path) => {
		try {
			await stat(path);
			return true;
		} catch {
			return false;
		}
	},
};

export interface SwapRecord {
	readonly version: 1;
	readonly appPath: string;
	readonly stage: string;
	readonly backup: string;
}

export function swapPaths(appPath: string): { marker: string; stage: string } {
	return { marker: `${appPath}.crust-update.json`, stage: `${appPath}.crust-stage` };
}

export interface RecoveryResult {
	readonly action: "none" | "restored" | "completed" | "cleared" | "unresolved";
	readonly appPath?: string;
	readonly marker?: string;
}

function why(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

async function readRecord(fs: SwapFs, marker: string): Promise<SwapRecord | undefined> {
	if (!(await fs.exists(marker))) return undefined;
	try {
		const value = JSON.parse(await fs.read(marker)) as SwapRecord;
		if (
			value?.version !== 1 ||
			typeof value.appPath !== "string" ||
			typeof value.stage !== "string" ||
			typeof value.backup !== "string"
		) {
			return undefined;
		}
		return value;
	} catch {
		return undefined;
	}
}

export async function recoverSwap(fs: SwapFs, appPath: string): Promise<RecoveryResult> {
	const { marker } = swapPaths(appPath);
	const record = await readRecord(fs, marker);
	if (record === undefined) return { action: "none" };
	const appExists = await fs.exists(record.appPath);
	const stageExists = await fs.exists(record.stage);
	if (!appExists && stageExists) {
		await fs.rename(record.stage, record.appPath);
		await fs.remove(marker);
		return { action: "restored", appPath: record.appPath };
	}
	if (appExists && !stageExists) {
		await fs.remove(marker);
		return { action: "cleared", appPath: record.appPath };
	}
	if (appExists) {
		await fs.remove(record.backup);
		await fs.rename(record.stage, record.backup);
		await fs.remove(marker);
		return { action: "completed", appPath: record.appPath };
	}
	// Nothing is parked and nothing is installed; there is no copy to move, so leave the record.
	return { action: "unresolved", appPath: record.appPath, marker };
}

/** Settle an interrupted swap for this app. Called at plugin startup and before each install. */
export async function recoverInterruptedUpdate(appPath: string): Promise<RecoveryResult> {
	return await recoverSwap(swapFs, appPath);
}

export async function replaceBundleWithRecovery(
	fs: SwapFs,
	source: string,
	target: string,
	backup: string,
): Promise<void> {
	const real = await fs.realpath(target).catch(() => target);
	const { marker, stage } = swapPaths(real);
	await recoverSwap(fs, real);
	await fs.write(marker, JSON.stringify({ version: 1, appPath: real, stage, backup }));
	try {
		await fs.rename(real, stage);
	} catch (error) {
		await fs.remove(marker);
		throw error;
	}
	try {
		await fs.rename(source, real);
	} catch (error) {
		try {
			await fs.rename(stage, real);
			await fs.remove(marker);
		} catch (rollback) {
			throw new UpdaterAdapterError(
				"rollback-failed",
				`updater: install failed (${why(error)}) and restoring ${stage} also failed ` +
					`(${why(rollback)}); the app at ${real} is absent, its only copy is parked at ` +
					`${stage}, and ${marker} records the swap`,
			);
		}
		throw error;
	}
	// The new bundle is in place, so the earlier backup is no longer needed for this swap.
	try {
		await fs.remove(backup);
		await fs.rename(stage, backup);
		await fs.remove(marker);
	} catch (error) {
		throw new UpdaterAdapterError(
			"install-failed",
			`updater: the new bundle is at ${real}, but parking the earlier one at ${backup} ` +
				`failed (${why(error)}); ${marker} records the swap`,
		);
	}
}
