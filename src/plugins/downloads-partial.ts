/**
 * The one write the downloads plugin performs outside WebKit: removing the half-written file of a
 * download that failed or was cancelled. Kept apart from `downloads.ts` so the command registry
 * stays under the repo's 200-line cap, and because it is the only place the adapter's optional
 * partial-path hook is allowed to run — a finished file is the product and is never touched.
 */

import { rmSync } from "node:fs";

import type { DownloadsAdapter } from "./downloads-types.ts";

/** An adapter that can name the half-written file WebKit was told to use. */
type PartialAwareAdapter = DownloadsAdapter & {
	partialPath?: (id: string) => string | undefined;
};

/**
 * Ask the adapter for `id`'s partial path and remove it. Nothing happens for an adapter with no
 * hook, and a finished entry's `path` never reaches `rmSync`: only `partialPath` is consulted.
 */
export function removePartialFile(adapter: DownloadsAdapter | undefined, id: string): void {
	const path = (adapter as PartialAwareAdapter | undefined)?.partialPath?.(id);
	if (path) rmSync(path, { force: true });
}
