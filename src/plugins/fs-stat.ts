/**
 * `stat` for `crust:fs`, split from `fs.ts` at the file cap. The answer comes from an opened
 * descriptor whose identity is compared with the entry the scope approved, never from the path
 * alone: between the check and the use a leaf can be swapped for a symlink, and a plain `stat`
 * would then describe the file it resolves to while the caller passed an in-scope path.
 */

import { constants as fsConstants } from "node:fs";
import { open } from "node:fs/promises";

import { CrustError } from "../bridge/errors";
import type { ScopedPath } from "./fs-binary.ts";
import type { StatArgs, StatResult } from "./fs-types.ts";

function refused(path: string): CrustError {
	return new CrustError("outside-scope", `fs: ${path} is outside the app's scope`);
}

/** The `stat` command, addressed by the plugin that spreads it into its own table. */
export function statCommands(scoped: (value: unknown) => Promise<ScopedPath>) {
	return {
		stat: async ({ path }: StatArgs): Promise<StatResult> => {
			const { path: raw, approved: target, guard, fileIdentity } = await scoped(path);
			await guard();
			let handle: Awaited<ReturnType<typeof open>>;
			try {
				// The shape `readTextFile` established (fs.ts): O_NOFOLLOW refuses a leaf that became
				// a symlink since approval, O_NONBLOCK so a FIFO in scope cannot stall the bridge.
				handle = await open(
					target,
					fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK,
				);
			} catch (error) {
				const code = (error as { code?: string } | undefined)?.code;
				if (code === "ENOENT")
					throw new CrustError("not-found", `fs.stat: no path at ${target}`);
				// ELOOP: the leaf is a symlink now, so nothing at this path was approved.
				if (code === "ELOOP") throw refused(target);
				throw error;
			}
			try {
				const info = await handle.stat();
				// A swapped parent still resolves the path, so the descriptor is the only proof of
				// which file was opened; a mismatch is refused, never answered with its metadata.
				if (
					fileIdentity !== undefined &&
					(info.dev !== fileIdentity.dev || info.ino !== fileIdentity.ino)
				) {
					throw refused(target);
				}
				return {
					path: raw,
					directory: info.isDirectory(),
					size: info.isDirectory() ? 0 : info.size,
					modified: info.mtimeMs,
				};
			} finally {
				await handle.close();
			}
		},
	};
}
