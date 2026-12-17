/**
 * The write body shared by text and binary commands. The scoped path uses only verified handles;
 * the unscoped path keeps the original path-based behaviour, because no boundary exists to guard.
 */

import { constants as fsConstants } from "node:fs";
import { mkdir as mkdirPath, open } from "node:fs/promises";
import { dirname } from "node:path";

import { outsideScope } from "./fs-scope-path.ts";
import { withParent } from "./fs-handle.ts";
import type { FsScope } from "./fs-scope.ts";
import type { FsHandle, FsMutateBackend, ScopedPath } from "./fs-mutate-types.ts";

export interface WriteOutcome {
	bytes: number;
}

function matches(
	actual: { dev: number; ino: number },
	expected: { dev: number; ino: number },
): boolean {
	return actual.dev === expected.dev && actual.ino === expected.ino;
}

/**
 * Create any missing parent components from the verified handle, then open the leaf with `O_EXCL`
 * when it did not exist at approval. An existing leaf is verified before the deferred truncate, so
 * no parent string is ever re-resolved and no outside file is touched before the refusal.
 */
export async function writeScoped(
	backend: FsMutateBackend,
	scopedPath: ScopedPath,
	data: Uint8Array,
): Promise<WriteOutcome> {
	return await withParent(backend, scopedPath, async (parent, missing) => {
		let cursor: FsHandle = parent;
		const created: FsHandle[] = [];
		try {
			for (const name of missing) {
				await backend.mkdir(cursor, name);
				cursor = await backend.openDir(cursor, name);
				created.push(cursor);
			}
			const exclusive = scopedPath.fileIdentity === undefined;
			const file = await backend.openFile(cursor, scopedPath.leaf, {
				create: exclusive,
				exclusive,
			});
			try {
				const identity = await backend.identity(file);
				if (
					scopedPath.fileIdentity !== undefined &&
					!matches(identity, scopedPath.fileIdentity)
				) {
					throw outsideScope(scopedPath.approved);
				}
				await backend.truncate(file);
				return { bytes: await backend.write(file, data) };
			} finally {
				await backend.close(file);
			}
		} finally {
			for (const handle of created.reverse()) await backend.close(handle);
		}
	});
}

/** The original path-based write, retained verbatim for plugins with no scope at all. */
export async function writeLegacy(
	scope: FsScope,
	scopedPath: ScopedPath,
	data: Uint8Array,
	command: string,
): Promise<WriteOutcome> {
	const file = scopedPath.approved;
	const parent = dirname(file);
	if (scopedPath.fileIdentity === undefined) {
		await mkdirPath(parent, { recursive: true });
		await scope.check(parent);
		await scope.check(file);
	} else {
		await scopedPath.guard();
	}
	const fd = await open(
		file,
		fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_NOFOLLOW | fsConstants.O_TRUNC,
		0o666,
	);
	try {
		const info = await fd.stat();
		if (scopedPath.fileIdentity !== undefined && !matches(info, scopedPath.fileIdentity)) {
			throw outsideScope(file);
		}
		return { bytes: (await fd.write(data)).bytesWritten };
	} finally {
		await fd.close();
	}
}
