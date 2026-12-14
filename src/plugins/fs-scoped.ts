/**
 * The `scoped` and `scopedEntry` helpers for `crust:fs`, split out so `fs.ts` stays under the line cap.
 * They resolve once, check the scope, and capture the parent's identity so the open can be verified
 * against it: a symlink flip of the parent between approval and open changes the parent's canonical
 * path or its dev/ino.
 */
import type { Dirent } from "node:fs";
import { stat as statPath } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { CrustError } from "../bridge/errors";
import { canonical, entryPath, samePath } from "./fs-scope-path.ts";
import type { FsScope } from "./fs-scope.ts";
import type { ScopedPath } from "./fs-binary.ts";

export function createScoped(scope: FsScope) {
	const scoped = async (value: unknown): Promise<ScopedPath> => {
		if (typeof value !== "string" || value.length === 0) {
			throw new CrustError("bad-request", 'fs: "path" must be a non-empty string');
		}
		const approved = await canonical(value);
		await scope.check(approved);
		const parent = dirname(approved);
		const parentCanonical = await canonical(parent);
		let parentIdentity: { dev: number; ino: number } | undefined;
		try {
			const info = await statPath(parent);
			parentIdentity = { dev: info.dev, ino: info.ino };
		} catch {
			/* parent may be absent for a write; the open will fail then */
		}
		let fileIdentity: { dev: number; ino: number } | undefined;
		try {
			const info = await statPath(approved);
			fileIdentity = { dev: info.dev, ino: info.ino };
		} catch {
			/* a not-yet-existing file has no identity to compare */
		}
		const guard = async (): Promise<void> => {
			// Re-verify the parent immediately before the open: a swapped parent changes its
			// canonical path or its dev/ino, and this is the only synchronous check left before
			// the open happens.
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
		return { path: resolve(value), approved, guard, fileIdentity };
	};

	const scopedEntry = async (
		value: unknown,
	): Promise<{ raw: string; entry: string; guard: () => Promise<void> }> => {
		const { path: raw, guard: fileGuard } = await scoped(value);
		const entry = await entryPath(value as string);
		const prefixes = await scope.list();
		if (!prefixes.some((prefix) => samePath(prefix, entry))) {
			await scope.check(dirname(entry));
		}
		const parent = dirname(entry);
		const parentCanonical = await canonical(parent);
		let parentIdentity: { dev: number; ino: number } | undefined;
		try {
			const info = await statPath(parent);
			parentIdentity = { dev: info.dev, ino: info.ino };
		} catch {
			/* parent may be absent */
		}
		const guard = async (): Promise<void> => {
			await fileGuard();
			const nowCanonical = await canonical(parent);
			if (nowCanonical !== parentCanonical) {
				throw new CrustError("outside-scope", `fs: ${entry} is outside the app's scope`);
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
						`fs: ${entry} is outside the app's scope`,
					);
				}
			}
		};
		return { raw, entry, guard };
	};

	const entrySize = async (entry: Dirent, full: string): Promise<number> => {
		const approved = await canonical(full);
		if (entry.isSymbolicLink()) {
			try {
				await scope.check(approved);
			} catch {
				return 0;
			}
		}
		const info = await statPath(approved).catch(() => undefined);
		return info?.size ?? 0;
	};

	return { scoped, scopedEntry, entrySize };
}
