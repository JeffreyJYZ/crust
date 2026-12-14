/**
 * The store's identity and ancestry, the part of the guard a path string cannot carry.
 *
 * `scope.json`'s canonical path is a name, and a name is exactly what an attacker changes: rename
 * its directory and the same file answers to a new path, so a string comparison lets a page read,
 * rewrite or delete the grant list. `dev`/`ino` follow the file through a rename, so the identity is
 * kept beside the path and re-read on every check: a target carrying it is refused wherever it is
 * addressed from. The directory above the store is protected from mutation for the same reason,
 * since removing or renaming it takes the store along.
 */

import { stat } from "node:fs/promises";
import { dirname, join } from "node:path";

import { CrustError } from "../bridge/errors";
import { canonical, sameOrAncestor, samePath } from "./fs-scope-path.ts";
import { SCOPE_FILE, SCOPE_TMP } from "./fs-scope-store.ts";

export interface FileIdentity {
	dev: number;
	ino: number;
}

/** A page addressed the store: named so a page author reads the fix rather than a bare 403. */
export function storeRefused(path: string): CrustError {
	return new CrustError(
		"outside-scope",
		`fs: ${path} is the fs scope store (${SCOPE_FILE}), which no page command may touch, grants come from the host, through fs.scope in the app config or createFsPlugin({ allow })`,
	);
}

export function createStoreGuard(file: string) {
	let resolved: Promise<string> | undefined;
	const store = (): Promise<string> => (resolved ??= canonical(file));
	let identity: FileIdentity | undefined;

	/**
	 * Re-read the store's identity. A missing store keeps the last known one on purpose: that is a
	 * moved store, the case this exists for, so a failed stat never clears it.
	 */
	const refresh = async (): Promise<void> => {
		const info = await stat(await store()).catch(() => undefined);
		if (info !== undefined) identity = { dev: info.dev, ino: info.ino };
	};

	/**
	 * Whether `target` is the store under another name, inside the store's private temp directory,
	 * or (for a mutation) somewhere above the store's own directory.
	 */
	const protects = async (target: string, mutate: boolean): Promise<boolean> => {
		await refresh();
		const own = await store();
		if (samePath(target, own)) return true;
		if (identity !== undefined) {
			const targetInfo = await stat(target).catch(() => undefined);
			if (
				targetInfo !== undefined &&
				targetInfo.dev === identity.dev &&
				targetInfo.ino === identity.ino
			) {
				return true;
			}
		}
		if (sameOrAncestor(join(dirname(own), SCOPE_TMP), target)) return true;
		if (!mutate) return false;
		return sameOrAncestor(target, dirname(own));
	};

	return { refresh, protects };
}
