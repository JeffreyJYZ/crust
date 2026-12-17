/**
 * The core's only caller of a mutation backend: choose the verified scope root, walk the canonical
 * parent components with no-follow opens, run the operation against the final handle, and release
 * every handle. No path is re-resolved after the walk, so a renamed parent cannot redirect it.
 */

import { outsideScope } from "./fs-scope-path.ts";
import type { FileIdentity, FsHandle, FsMutateBackend, ScopedPath } from "./fs-mutate-types.ts";

function sameIdentity(left: FileIdentity, right: FileIdentity): boolean {
	return left.dev === right.dev && left.ino === right.ino;
}

/** Open the verified root and every canonical parent, then hand the final handle to `run`. */
export async function withParent<T>(
	backend: FsMutateBackend,
	scopedPath: ScopedPath,
	run: (parent: FsHandle, missing: string[]) => Promise<T>,
): Promise<T> {
	if (scopedPath.prefix === undefined) throw outsideScope(scopedPath.approved);
	const opened: FsHandle[] = [];
	let current = await backend.openRoot(scopedPath.prefix);
	opened.push(current);
	try {
		const rootId = await backend.identity(current);
		if (
			scopedPath.prefixIdentity === undefined ||
			!sameIdentity(rootId, scopedPath.prefixIdentity)
		) {
			throw outsideScope(scopedPath.approved);
		}
		for (const component of scopedPath.chain) {
			const next = await backend.openDir(current, component.name, component.identity);
			opened.push(next);
			const id = await backend.identity(next);
			if (!sameIdentity(id, component.identity)) throw outsideScope(scopedPath.approved);
			current = next;
		}
		return await run(current, scopedPath.missing);
	} finally {
		for (const handle of opened.reverse()) await backend.close(handle);
	}
}

/** Recursively clear a verified directory. A symlink child is an entry, never a subtree. */
async function clearTree(backend: FsMutateBackend, dir: FsHandle): Promise<void> {
	for (const child of await backend.children(dir)) {
		if (child.link) {
			await backend.unlink(dir, child.name, false);
			continue;
		}
		if (child.directory) {
			const sub = await backend.openDir(dir, child.name);
			try {
				await clearTree(backend, sub);
			} finally {
				await backend.close(sub);
			}
			await backend.unlink(dir, child.name, true);
		} else {
			await backend.unlink(dir, child.name, false);
		}
	}
}

/** `remove` against the verified parent. A leaf symlink is unlinked, never traversed. */
export async function removeScoped(
	backend: FsMutateBackend,
	scopedPath: ScopedPath,
	recursive: boolean,
): Promise<void> {
	await withParent(backend, scopedPath, async (parent) => {
		if (await backend.isLink(parent, scopedPath.leaf)) {
			await backend.unlink(parent, scopedPath.leaf, false);
			return;
		}
		if (recursive) {
			const dir = await backend.openDir(parent, scopedPath.leaf).catch(() => undefined);
			if (dir !== undefined) {
				try {
					await clearTree(backend, dir);
				} finally {
					await backend.close(dir);
				}
				await backend.unlink(parent, scopedPath.leaf, true);
				return;
			}
		}
		await backend.unlink(parent, scopedPath.leaf, false);
	});
}

/** `rename` with both parents verified independently before the one syscall. */
export async function renameScoped(
	backend: FsMutateBackend,
	source: ScopedPath,
	destination: ScopedPath,
): Promise<void> {
	await withParent(backend, source, async (from) => {
		await withParent(backend, destination, async (to) => {
			await backend.rename(from, source.leaf, to, destination.leaf);
		});
	});
}
