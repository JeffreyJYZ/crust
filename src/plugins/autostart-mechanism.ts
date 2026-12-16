/**
 * The disk half every login-item mechanism shares: one absolute path, an atomic write so a crash
 * leaves the previous entry intact, and a read-back. `autostart.ts` picks which OS's mechanism a
 * call gets; nothing here knows what the file means to the OS that reads it.
 */

import { randomUUID } from "node:crypto";
import { rename, rm, stat, unlink, writeFile } from "node:fs/promises";

/** One OS's login item: where it lives, how to arm it, and how to read what is really there. */
export interface AutostartMechanism {
	/** Absolute path of the entry file, for the typed answer and for a refusal to name. */
	path: string;
	/** Arm login start for this app path. Throws; the caller turns that into `handler-error`. */
	write(appPath: string): Promise<void>;
	/** Read the mechanism back. Never the state a previous `write` asked for. */
	enabled(): Promise<boolean>;
	/** Remove the entry. Throws; the caller turns that into `handler-error`. */
	remove(): Promise<void>;
}

export function reasonOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export async function exists(path: string): Promise<boolean> {
	return await stat(path).then(
		() => true,
		() => false,
	);
}

const pending = new Map<string, Promise<unknown>>();

/** Entries for one path queue behind each other across plugin instances in this process. */
async function withTargetLock<T>(target: string, work: () => Promise<T>): Promise<T> {
	const previous = pending.get(target);
	const current = (async () => {
		if (previous !== undefined) await previous.catch(() => {});
		return await work();
	})();
	pending.set(target, current);
	try {
		return await current;
	} finally {
		if (pending.get(target) === current) pending.delete(target);
	}
}

/** Write beside the target then rename, so the entry is either absent or complete. */
export async function writeAtomic(target: string, contents: string): Promise<void> {
	await withTargetLock(target, async () => {
		let temp: string | undefined = `${target}.${process.pid}.${randomUUID()}.tmp`;
		try {
			// `wx` refuses an existing name instead of truncating another writer's temp file.
			await writeFile(temp, contents, { encoding: "utf8", mode: 0o644, flag: "wx" });
			await rename(temp, target);
			temp = undefined;
		} finally {
			if (temp !== undefined) await unlink(temp).catch(() => {});
		}
	});
}

/** Remove under the same per-target lock the write holds, so a delete cannot land between write and rename. */
export async function removeAtomic(target: string): Promise<void> {
	await withTargetLock(target, async () => {
		await rm(target, { force: true });
	});
}
