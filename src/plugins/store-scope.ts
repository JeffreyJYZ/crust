/**
 * `crust:store`'s per-store disk state. One file per store under the app data root: the default store stays `store.json`, and a named store gets `store.<name>.json`, so two features can keep separate keys without prefixing strings. The state lives here so `store.ts` stays a thin command table and the corrupt-file quarantine is shared by every store.
 */

import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { CrustError } from "../bridge/errors";
import { readStore, STORE_FILE, type StoreEntries, withFileLock, writeStore } from "./store-file";

/** Every command's answer base, so a caller learns which file it reached. */
export interface StoreAnswer {
	ok: true;
	/** Absolute path of the store's JSON file. */
	path: string;
	/** Set once, on the first answer after a corrupt file was moved aside. */
	recovered?: string;
}

/** The prefix that keeps a named store's file distinct from the default one. */
export const NAMED_STORE_PREFIX = "store.";
export const NAMED_STORE_SUFFIX = ".json";

/**
 * The file a store name maps to. The empty name is the original `store.json`;
 * a named one is `store.<name>.json`. Name validation lives here, the one place
 * a store name becomes a path, so a traversal can never reach a parent directory.
 */
export function storeFileFor(root: string, name: string): string {
	if (name === "") return join(root, STORE_FILE);
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes("..")) {
		throw new CrustError("bad-request", `store: invalid store name ${JSON.stringify(name)}`);
	}
	return join(root, `${NAMED_STORE_PREFIX}${name}${NAMED_STORE_SUFFIX}`);
}

/** Case fold that decides whether two store names can reach one file. */
export function foldStoreName(name: string): string {
	return name.toLowerCase();
}

function storeNameFromFile(entry: string): string | undefined {
	if (!entry.startsWith(NAMED_STORE_PREFIX) || !entry.endsWith(NAMED_STORE_SUFFIX)) {
		return undefined;
	}
	return entry.slice(NAMED_STORE_PREFIX.length, entry.length - NAMED_STORE_SUFFIX.length);
}

/**
 * Refuse a store name whose case fold is already taken when the volume folds case.
 * `known` is what this plugin instance has created; the directory listing catches a
 * name another instance or process already wrote. A case-sensitive volume keeps both,
 * so the fold is only an identity after the probe says the filesystem treats it as one.
 */
export async function assertNoCaseClash(
	root: string,
	name: string,
	known: Iterable<string>,
): Promise<void> {
	const folded = foldStoreName(name);
	const sibling = [...known].find(
		(seen) => seen !== "" && seen !== name && foldStoreName(seen) === folded,
	);
	const target = `${NAMED_STORE_PREFIX}${name}${NAMED_STORE_SUFFIX}`;
	const entries = await readdir(root).catch(() => [] as string[]);
	const onDisk = entries.find(
		(entry) => entry !== target && foldStoreName(entry) === foldStoreName(target),
	);
	if (sibling === undefined && onDisk === undefined) return;
	if (!(await isCaseInsensitive(root))) return;
	const other = sibling ?? storeNameFromFile(onDisk ?? "") ?? String(onDisk);
	throw new CrustError(
		"bad-request",
		`store: name ${JSON.stringify(name)} collides with ${JSON.stringify(other)}: on a case-insensitive volume both are ${JSON.stringify(`${NAMED_STORE_PREFIX}${folded}${NAMED_STORE_SUFFIX}`)}`,
	);
}

/**
 * Whether the volume holding `directory` folds case in file names. Probed with a
 * throwaway file rather than assumed from the platform: APFS is case-insensitive by
 * default but can be created case-sensitive, NTFS can opt in per directory, and ext4
 * never folds. A probe is the only answer that is right on every host.
 */
export async function isCaseInsensitive(directory: string): Promise<boolean> {
	await mkdir(directory, { recursive: true });
	const base = `.case-probe-${process.pid}-${Math.random().toString(36).slice(2)}-Aa`;
	const probe = join(directory, base);
	try {
		await writeFile(probe, "");
		try {
			await stat(join(directory, base.toLowerCase()));
			return true;
		} catch {
			return false;
		}
	} finally {
		await rm(probe, { force: true });
	}
}

/** One store's lazy load and atomic persist, keyed by its resolved file. */
export class StoreScope {
	readonly file: string;
	private cache: { entries: StoreEntries; stamp: string } | undefined;
	private recovered: string | undefined;

	constructor(file: string) {
		this.file = file;
	}

	/** What a cached parse is valid for: mtime and size, both from one cheap stat. */
	private async stamp(): Promise<string> {
		try {
			const info = await stat(this.file);
			return `${info.mtimeMs}:${info.size}`;
		} catch {
			return "missing";
		}
	}

	/**
	 * Read once, then keep the parse only while the file is unchanged. Every call stats
	 * first: a second instance, an editor or a restored backup can rewrite the file under
	 * this one, and a cache that never checks would answer stale keys for the rest of the
	 * process. The atomic write means any change moves mtime and usually size, and APFS,
	 * ext4 and NTFS all keep sub-second mtimes, so one stat is a sound invalidation.
	 */
	async loaded(): Promise<StoreEntries> {
		const stamp = await this.stamp();
		if (this.cache !== undefined && this.cache.stamp === stamp) return this.cache.entries;
		const read = await readStore(this.file);
		if (read.corrupt !== undefined) this.recovered = read.corrupt;
		this.cache = { entries: read.entries, stamp };
		return read.entries;
	}

	/** Called after the work, so a load inside this command reports its recovery in this answer. */
	answer(): StoreAnswer {
		const base: StoreAnswer = { ok: true, path: this.file };
		if (this.recovered !== undefined) {
			base.recovered = this.recovered;
			this.recovered = undefined;
		}
		return base;
	}

	/**
	 * Serialised read-modify-write. Re-reads the file inside the queue so a command in a second
	 * plugin instance, or a concurrent command here, cannot be clobbered by a stale snapshot.
	 * Return `undefined` to leave the file untouched, e.g. deleting a key that was never there.
	 */
	async mutate(run: (current: StoreEntries) => StoreEntries | undefined): Promise<void> {
		await withFileLock(this.file, async () => {
			const read = await readStore(this.file);
			if (read.corrupt !== undefined) this.recovered = read.corrupt;
			const next = run(read.entries);
			// Whatever the locked read saw is newer than the cache, and a write moves the
			// stamp again, so the next read starts clean rather than trusting either.
			this.cache = undefined;
			if (next === undefined) return;
			await writeStore(this.file, next);
		});
	}
}
