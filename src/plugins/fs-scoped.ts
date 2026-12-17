/**
 * The `scoped` and `scopedEntry` helpers for `crust:fs`, split out so `fs.ts` stays under the line cap.
 * They resolve once, check the scope, and capture the identities the descriptor walk re-verifies:
 * a symlink flip of any parent between approval and mutation changes that component's dev/ino, and
 * the walk opens each component with no-follow so a flipped link is refused before any syscall.
 */
import type { Dirent } from "node:fs";
import { lstat, stat as statPath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { CrustError } from "../bridge/errors";
import type { ChainComponent, FileIdentity, ScopedPath } from "./fs-mutate-types.ts";
import { canonical, contains, entryPath, samePath } from "./fs-scope-path.ts";
import type { FsScope } from "./fs-scope.ts";
import type { ListEntry } from "./fs-types.ts";

const identity = async (path: string): Promise<FileIdentity | undefined> => {
	try {
		const info = await statPath(path);
		return { dev: info.dev, ino: info.ino };
	} catch {
		return undefined;
	}
};

/** A parent component is verified with no-follow, so a link in place of a directory is refused. */
const componentIdentity = async (path: string): Promise<FileIdentity | undefined> => {
	try {
		const info = await lstat(path);
		return { dev: info.dev, ino: info.ino };
	} catch {
		return undefined;
	}
};

export function createScoped(scope: FsScope) {
	/**
	 * Build the immutable description the backend walks. `parent` is already canonical, and `leaf`
	 * is left as the caller named it, so `remove`/`rename` still act on a leaf symlink itself.
	 */
	const describe = async (
		path: string,
		approved: string,
		parent: string,
		leaf: string,
		mutate: boolean,
	): Promise<ScopedPath> => {
		await scope.check(approved, { mutate });
		const prefixes = await scope.list();
		let prefix: string | undefined;
		for (const candidate of prefixes) {
			if (
				contains(candidate, parent) &&
				(prefix === undefined || candidate.length > prefix.length)
			) {
				prefix = candidate;
			}
		}
		const chain: ChainComponent[] = [];
		const missing: string[] = [];
		let prefixIdentity: FileIdentity | undefined;
		if (prefix !== undefined) {
			prefixIdentity = await identity(prefix);
			let cursor = prefix;
			let absent = false;
			for (const name of relative(prefix, parent).split(sep).filter(Boolean)) {
				cursor = join(cursor, name);
				if (!absent) {
					const id = await componentIdentity(cursor);
					if (id !== undefined) {
						chain.push({ name, identity: id });
						continue;
					}
					absent = true;
				}
				missing.push(name);
			}
		}
		const parentIdentity = await identity(parent);
		const fileIdentity = await identity(approved);
		const parentCanonical = await canonical(parent);
		const guard = async (): Promise<void> => {
			// Re-verify the parent immediately before a path-based open: a swapped parent changes
			// its canonical path or its dev/ino, and this is the only check left before that open.
			const nowCanonical = await canonical(parent);
			if (nowCanonical !== parentCanonical) {
				throw new CrustError("outside-scope", `fs: ${approved} is outside the app's scope`);
			}
			if (parentIdentity !== undefined) {
				const now = await statPath(parent).catch(() => undefined);
				if (
					now === undefined ||
					now.dev !== parentIdentity.dev ||
					now.ino !== parentIdentity.ino
				) {
					throw new CrustError(
						"outside-scope",
						`fs: ${approved} is outside the app's scope`,
					);
				}
			}
			if (fileIdentity !== undefined) {
				const now = await statPath(approved).catch(() => undefined);
				if (
					now === undefined ||
					now.dev !== fileIdentity.dev ||
					now.ino !== fileIdentity.ino
				) {
					throw new CrustError(
						"outside-scope",
						`fs: ${approved} is outside the app's scope`,
					);
				}
			}
		};
		return {
			path,
			approved,
			guard,
			fileIdentity,
			prefix,
			prefixIdentity,
			parent,
			leaf,
			chain,
			missing,
		};
	};

	const scoped = async (value: unknown, mutate = false): Promise<ScopedPath> => {
		if (typeof value !== "string" || value.length === 0) {
			throw new CrustError("bad-request", 'fs: "path" must be a non-empty string');
		}
		const approved = await canonical(value);
		const parent = dirname(approved);
		return describe(resolve(value), approved, parent, basename(approved), mutate);
	};

	const scopedEntry = async (
		value: unknown,
		mutate = false,
	): Promise<{
		raw: string;
		entry: string;
		guard: () => Promise<void>;
		scopedPath: ScopedPath;
	}> => {
		if (typeof value !== "string" || value.length === 0) {
			throw new CrustError("bad-request", 'fs: "path" must be a non-empty string');
		}
		const raw = resolve(value);
		const entry = await entryPath(value);
		const prefixes = await scope.list();
		if (!prefixes.some((prefix) => samePath(prefix, entry))) {
			await scope.check(dirname(entry));
		}
		const scopedPath = await describe(raw, entry, dirname(entry), basename(entry), mutate);
		return { raw, entry, guard: scopedPath.guard, scopedPath };
	};

	const entrySize = async (full: string): Promise<number | undefined> => {
		const approved = await canonical(full);
		// Every entry, not only a link: `full` is built from a canonical parent, but a name, or a
		// swapped directory, can still resolve outside, and `stat` must never run on that target.
		try {
			await scope.check(approved);
		} catch {
			return undefined;
		}
		const info = await statPath(approved).catch(() => undefined);
		return info?.size ?? 0;
	};

	/**
	 * One entry of `fs.list`: `dir` is canonical, so `dir/name` names the entry `readdir` saw. A
	 * blocked entry carries no path and no size, because either would describe a file outside the scope.
	 */
	const listedEntry = async (entry: Dirent, dir: string): Promise<ListEntry> => {
		const full = resolve(dir, entry.name);
		const size = await entrySize(full);
		if (size === undefined) return { name: entry.name, directory: false, blocked: true };
		return {
			name: entry.name,
			path: full,
			directory: entry.isDirectory(),
			size: entry.isDirectory() ? 0 : size,
		};
	};

	return { scoped, scopedEntry, listedEntry };
}
