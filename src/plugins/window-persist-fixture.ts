/**
 * The temp-root plumbing `window-state`'s suites share: one directory per test, removed afterwards,
 * and the two reads a save or a repair is checked with. Split out so the single-window suite and the
 * concurrency one name the same file rather than two copies of it.
 */

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function scratchRoot(): Promise<string> {
	return await mkdtemp(join(tmpdir(), "crust-window-state-"));
}

export async function removeRoot(root: string): Promise<void> {
	await rm(root, { recursive: true, force: true });
}

/** The one file a window-state root holds. */
export function stateFile(root: string): string {
	return join(root, "window-state.json");
}

/** What that file currently says, parsed; a corrupt file throws, which is itself a failed assertion. */
export async function written(root: string): Promise<unknown> {
	return JSON.parse(await readFile(stateFile(root), "utf8"));
}
