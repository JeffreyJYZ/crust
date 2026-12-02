/**
 * The digest of a directory artifact. `install` re-runs this before swapping the bundle in, so it
 * must cover everything that can change without touching file bytes: the entry's type, its
 * permission bits and, for a symlink, the target it points at. `lstat` and `readdir` enumerate the
 * tree without following links; a link is hashed as a link and never as the bytes behind it.
 */

import type { Hash } from "node:crypto";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import { join } from "node:path";

import { UpdaterAdapterError } from "./updater-args";

/** Backstops for a tree that keeps growing while it is being digested. */
export const MAX_TREE_NODES = 100_000;
export const MAX_TREE_DEPTH = 128;

interface Walk {
	nodes: number;
}

async function digestTree(
	hash: Hash,
	path: string,
	name: string,
	walk: Walk,
	depth: number,
): Promise<void> {
	walk.nodes += 1;
	if (walk.nodes > MAX_TREE_NODES) {
		throw new UpdaterAdapterError(
			"invalid-archive",
			`updater: the tree has more than ${MAX_TREE_NODES} entries`,
		);
	}
	if (depth > MAX_TREE_DEPTH) {
		throw new UpdaterAdapterError(
			"invalid-archive",
			`updater: the tree is deeper than ${MAX_TREE_DEPTH} entries`,
		);
	}
	const info = await lstat(path);
	const mode = (info.mode & 0o7777).toString(8);
	if (info.isSymbolicLink()) {
		hash.update(`l ${name} ${mode}\n`);
		hash.update(await readlink(path));
		return;
	}
	if (info.isDirectory()) {
		hash.update(`d ${name} ${mode}\n`);
		// The name is relative to the bundle root, never the basename: moving a file between
		// directories must change the digest a receipt recorded.
		for (const entry of (await readdir(path)).sort()) {
			const relative = name === "" ? entry : `${name}/${entry}`;
			await digestTree(hash, join(path, entry), relative, walk, depth + 1);
		}
		return;
	}
	hash.update(`f ${name} ${mode}\n`);
	hash.update(await readFile(path));
}

/** Hash one root as the sorted, typed tree the receipt compares on install. */
export async function digestTreeAt(hash: Hash, path: string): Promise<void> {
	await digestTree(hash, path, "", { nodes: 0 }, 0);
}
