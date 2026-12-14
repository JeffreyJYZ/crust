/**
 * `crust:fs`, text files, directories and their metadata. Every failure carries a structured code (`not-found`, `bad-request`, `outside-scope`), and nothing here is synchronous because one blocking handler stalls every other invoke on the bridge (`research/bridge.md` §Concurrency).
 * `list`, `stat`, `remove` and `rename` exist because a real app asked: notes on disk need a listing and a delete, and without them every app reimplements path handling.
 */

import { constants as fsConstants } from "node:fs";
import {
	lstat,
	mkdir as mkdirPath,
	open,
	readdir,
	stat as statPath,
	rename as renamePath,
	rm,
	unlink,
} from "node:fs/promises";
import { dirname } from "node:path";

import { CrustError } from "../bridge/errors";
import { definePlugin } from "./define";
import { attempt } from "./fs-attempt.ts";
import { binaryCommands, type ScopedPath } from "./fs-binary.ts";
import { createFsScope, type FsScopeOptions, scopeCommands } from "./fs-scope.ts";
import { createScoped } from "./fs-scoped.ts";
import type {
	ListArgs,
	ListEntry,
	ListResult,
	ReadTextFileArgs,
	RemoveArgs,
	RemoveResult,
	RenameArgs,
	RenameResult,
	StatArgs,
	StatResult,
	WriteTextFileArgs,
	WriteTextFileResult,
} from "./fs-types.ts";

export type {
	MkdirArgs,
	MkdirResult,
	ReadBinaryArgs,
	WriteBinaryArgs,
	WriteBinaryResult,
} from "./fs-binary.ts";
export type { FsGrant, FsScopeOptions, FsScopeStatus } from "./fs-scope.ts";
export type {
	ListArgs,
	ListEntry,
	ListResult,
	ReadTextFileArgs,
	RemoveArgs,
	RemoveResult,
	RenameArgs,
	RenameResult,
	StatArgs,
	StatResult,
	WriteTextFileArgs,
	WriteTextFileResult,
} from "./fs-types.ts";

/** The plugin, with the config's `fs.scope` (and any persisted grant) as its boundary. */
export function createFsPlugin(options: FsScopeOptions = {}) {
	const scope = createFsScope(options);
	const { scoped, scopedEntry, listedEntry } = createScoped(scope);

	return definePlugin({
		name: "fs",
		commands: {
			readTextFile: async ({ path }: ReadTextFileArgs): Promise<string> => {
				const { approved: file, guard, fileIdentity } = await scoped(path);
				await guard();
				let handle: Awaited<ReturnType<typeof open>>;
				try {
					// O_NOFOLLOW refuses a leaf that became a symlink between approval and open.
					handle = await open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
				} catch (error) {
					const code = (error as { code?: string } | undefined)?.code;
					if (code === "ENOENT")
						throw new CrustError("not-found", `fs.readTextFile: no file at ${file}`);
					throw error;
				}
				try {
					const info = await handle.stat();
					if (
						fileIdentity !== undefined &&
						(info.dev !== fileIdentity.dev || info.ino !== fileIdentity.ino)
					) {
						throw new CrustError(
							"outside-scope",
							`fs: ${file} is outside the app's scope`,
						);
					}
					return await handle.readFile("utf8");
				} finally {
					await handle.close();
				}
			},
			writeTextFile: async ({
				path,
				contents,
			}: WriteTextFileArgs): Promise<WriteTextFileResult> => {
				const { approved: file, guard, fileIdentity } = await scoped(path, true);
				if (typeof contents !== "string") {
					throw new CrustError(
						"bad-request",
						'fs.writeTextFile: "contents" must be a string',
					);
				}
				const parent = dirname(file);
				if (fileIdentity === undefined) {
					// Create missing parents from the approved path, then re-check scope.
					await mkdirPath(parent, { recursive: true });
					await scope.check(parent);
					await scope.check(file);
				} else {
					await guard();
				}
				const fd = await open(
					file,
					fsConstants.O_WRONLY |
						fsConstants.O_CREAT |
						fsConstants.O_NOFOLLOW |
						fsConstants.O_TRUNC,
					0o666,
				);
				try {
					const info = await fd.stat();
					if (
						fileIdentity !== undefined &&
						(info.dev !== fileIdentity.dev || info.ino !== fileIdentity.ino)
					) {
						throw new CrustError(
							"outside-scope",
							`fs: ${file} is outside the app's scope`,
						);
					}
					const result = await fd.write(Buffer.from(contents, "utf8"));
					const bytes = result.bytesWritten;
					return { bytes };
				} finally {
					await fd.close();
				}
			},
			list: async ({ path }: ListArgs): Promise<ListResult> => {
				const { approved: dir } = await scoped(path);
				const entries = await attempt("list", dir, readdir(dir, { withFileTypes: true }));
				const listed: ListEntry[] = [];
				// Join the canonical dir, never the caller's lexical path: `resolve()` folds `..`
				// without following links, so a symlink before a `..` would name another file.
				for (const entry of entries) listed.push(await listedEntry(entry, dir));
				return {
					entries: listed.sort((left, right) => left.name.localeCompare(right.name)),
				};
			},
			stat: async ({ path }: StatArgs): Promise<StatResult> => {
				const { path: raw, approved: target } = await scoped(path);
				const info = await attempt("stat", target, statPath(target));
				return {
					path: raw,
					directory: info.isDirectory(),
					size: info.isDirectory() ? 0 : info.size,
					modified: info.mtimeMs,
				};
			},
			remove: async ({ path, recursive }: RemoveArgs): Promise<RemoveResult> => {
				const { raw, entry, guard } = await scopedEntry(path, true);
				await guard();
				const isLink = await lstat(entry).then(
					(info) => info.isSymbolicLink(),
					() => false,
				);
				// unlink addresses the entry itself, even when the caller asked to recurse.
				if (isLink) await attempt("remove", entry, unlink(entry));
				else await attempt("remove", entry, rm(entry, { recursive: recursive === true }));
				return { removed: true, path: raw };
			},
			rename: async ({ from, to }: RenameArgs): Promise<RenameResult> => {
				// Both ends: a rename out of a prefix leaks the file as surely as a read.
				const { entry: source, guard: guardSource } = await scopedEntry(from, true);
				const {
					raw,
					entry: destination,
					guard: guardDestination,
				} = await scopedEntry(to, true);
				await guardSource();
				await guardDestination();
				// rename replaces a symlinked destination entry; it never writes through one.
				await attempt("rename", source, renamePath(source, destination));
				return { path: raw };
			},
			...binaryCommands(scoped, scope),
			...scopeCommands(scope),
		},
	});
}

/** The default registration: no configured scope, so no restriction. */
export const fsPlugin = createFsPlugin();
