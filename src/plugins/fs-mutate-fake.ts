/**
 * Deterministic in-process replacement for the native mutation backend. Handles are integer ids
 * bound to the path resolved at open time, so a later swap of a directory name cannot redirect a
 * later operation: that is the descriptor property the real backend gets from fd/HANDLE semantics.
 *
 * Test support only; never registered in a plugin barrel.
 */

import {
	lstat,
	mkdir as makeDir,
	readdir,
	realpath,
	rename as renamePath,
	rmdir,
	truncate as truncatePath,
	unlink as unlinkPath,
	writeFile,
} from "node:fs/promises";
import { join, sep } from "node:path";

import { FsMutateError } from "./fs-mutate-error.ts";
import type { FileIdentity, FsHandle, FsMutateBackend } from "./fs-mutate-types.ts";

export interface FakeHooks {
	openDir?: (parent: string, name: string) => Promise<void> | void;
	openFile?: (
		parent: string,
		name: string,
		opts: { create: boolean; exclusive: boolean },
	) => Promise<void> | void;
	unlink?: (parent: string, name: string) => Promise<void> | void;
	rename?: (from: string, fromName: string, to: string, toName: string) => Promise<void> | void;
	mkdir?: (parent: string, name: string) => Promise<void> | void;
}

export interface FakeBackend extends FsMutateBackend {
	/** Open handles still held, so a test can assert that every walk released its descriptors. */
	openHandles(): number;
	/**
	 * Record that a directory was renamed and a symlink left at its old name. A real fd keeps the
	 * inode; the fake keeps the renamed path so an operation cannot follow the new link.
	 */
	aliasPath(oldPath: string, newPath: string): void;
}

interface Node {
	path: string;
	identity: FileIdentity;
}

export function createFakeBackend(hooks: FakeHooks = {}): FakeBackend {
	const nodes = new Map<number, Node>();
	const aliases = new Map<string, string>();
	let next = 1;

	const register = async (path: string): Promise<FsHandle> => {
		const resolved = await realpath(path);
		const info = await lstat(resolved);
		const handle = next++;
		nodes.set(handle, { path: resolved, identity: { dev: info.dev, ino: info.ino } });
		return handle;
	};

	const resolveAlias = (path: string): string => {
		for (const [oldPath, newPath] of aliases) {
			if (path === oldPath) return newPath;
			if (path.startsWith(`${oldPath}${sep}`))
				return `${newPath}${path.slice(oldPath.length)}`;
		}
		return path;
	};

	const parentPath = (handle: FsHandle): string => {
		const node = nodes.get(handle);
		if (node === undefined) throw new FsMutateError("io", "fake backend: handle was closed");
		return resolveAlias(node.path);
	};

	return {
		openHandles: () => nodes.size,
		aliasPath: (oldPath, newPath) => {
			aliases.set(oldPath, newPath);
		},

		openRoot: async (path) => {
			const info = await lstat(path).catch(() => undefined);
			if (info === undefined || info.isSymbolicLink() || !info.isDirectory()) {
				throw new FsMutateError(
					"outside-scope",
					"fake backend: scope root is not a directory",
				);
			}
			return await register(path);
		},

		openDir: async (parent, name, expected) => {
			await hooks.openDir?.(parentPath(parent), name);
			const path = join(parentPath(parent), name);
			const info = await lstat(path).catch(() => undefined);
			if (info === undefined || info.isSymbolicLink() || !info.isDirectory()) {
				throw new FsMutateError(
					"outside-scope",
					`fake backend: ${name} is not a directory`,
				);
			}
			const handle = await register(path);
			if (expected !== undefined) {
				const actual = nodes.get(handle)?.identity;
				if (
					actual === undefined ||
					actual.dev !== expected.dev ||
					actual.ino !== expected.ino
				) {
					nodes.delete(handle);
					throw new FsMutateError(
						"outside-scope",
						`fake backend: ${name} identity changed`,
					);
				}
			}
			return handle;
		},

		openFile: async (parent, name, opts) => {
			await hooks.openFile?.(parentPath(parent), name, opts);
			const path = join(parentPath(parent), name);
			const info = await lstat(path).catch(() => undefined);
			if (info !== undefined && info.isSymbolicLink()) {
				throw new FsMutateError("outside-scope", `fake backend: ${name} became a symlink`);
			}
			if (info === undefined) {
				if (!opts.create) throw new FsMutateError("not-found", `fake backend: no ${name}`);
				await writeFile(path, "", { flag: "wx" });
			} else if (opts.exclusive) {
				throw new FsMutateError("exists", `fake backend: ${name} already exists`);
			}
			return await register(path);
		},

		identity: async (handle) => {
			const node = nodes.get(handle);
			if (node === undefined)
				throw new FsMutateError("io", "fake backend: handle was closed");
			return node.identity;
		},

		isLink: async (parent, name) => {
			const info = await lstat(join(parentPath(parent), name)).catch(() => undefined);
			return info?.isSymbolicLink() === true;
		},

		write: async (handle, data) => {
			await writeFile(parentPath(handle), data);
			return data.byteLength;
		},

		truncate: async (handle) => {
			await truncatePath(parentPath(handle), 0);
		},

		unlink: async (parent, name, directory) => {
			await hooks.unlink?.(parentPath(parent), name);
			const path = join(parentPath(parent), name);
			if (directory) await rmdir(path);
			else await unlinkPath(path);
		},

		rename: async (from, fromName, to, toName) => {
			await hooks.rename?.(parentPath(from), fromName, parentPath(to), toName);
			await renamePath(join(parentPath(from), fromName), join(parentPath(to), toName));
		},

		mkdir: async (parent, name) => {
			await hooks.mkdir?.(parentPath(parent), name);
			await makeDir(join(parentPath(parent), name));
		},

		children: async (dir) => {
			const entries = await readdir(parentPath(dir), { withFileTypes: true });
			return entries.map((entry) => ({
				name: entry.name,
				link: entry.isSymbolicLink(),
				directory: entry.isDirectory(),
			}));
		},

		close: async (handle) => {
			nodes.delete(handle);
		},
	};
}
