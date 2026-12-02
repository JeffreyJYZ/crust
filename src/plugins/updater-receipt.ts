/**
 * `crust:updater`'s verification receipts: `download` records the artifact it verified, and
 * `install` refuses any path without one, so a page cannot hand the plugin a bundle it dropped on
 * disk and have it renamed over the running app.
 * The registry is per plugin instance and in memory only: a receipt cannot be forged, persisted or
 * replayed from an earlier run. Outstanding receipts are capped and their temp dirs are discarded
 * on eviction or at process shutdown, so a download nobody installs cannot pile up on disk.
 */

import { resolve } from "node:path";

import type { UpdaterFailure } from "./updater-args";
import type { UpdaterAdapter } from "./updater-types";

/** What `download` verified, in the run that verified it. */
export interface DownloadReceipt {
	/** The artifact `download` wrote, or the `.app` it extracted: the only path `install` accepts. */
	readonly path: string;
	/** Lowercase hex digest of that artifact, recomputed by `install` before the swap. */
	readonly sha256: string;
	/** The configured key that verified the signature; absent when no signature was claimed. */
	readonly signer?: string;
	/**
	 * The zip an extracted directory came from, with the digest verified over its bytes. `install`
	 * re-checks this as well, so a receipt covers both the archive that was signed and the tree
	 * that gets renamed.
	 */
	readonly archive?: { readonly path: string; readonly sha256: string };
	/** Adapter-owned temp dirs holding this artifact; removed once `install` no longer needs them. */
	readonly tempDirs?: readonly string[];
}

export interface Receipts {
	record(receipt: DownloadReceipt): Promise<void>;
	/** The receipt `download` recorded for exactly this path, if this run recorded one. */
	get(path: string): DownloadReceipt | undefined;
	/** Discard every receipt and its temp dirs; the shutdown hook calls this. */
	dispose(): Promise<void>;
}

/** Downloads with no install outlive no process and no more than this many of them stay live. */
export const MAX_OUTSTANDING_DOWNLOADS = 8;

const live = new Set<Receipts>();
let shutdownHooked = false;

/** One hook for all plugin instances, so a test suite creating many adds no listener per plugin. */
function hookShutdown(): void {
	if (shutdownHooked) return;
	shutdownHooked = true;
	process.once("beforeExit", () => {
		void cleanupAllReceipts();
	});
}

/** Discard what this process never installed; both the shutdown hook and a test call this. */
export async function cleanupAllReceipts(): Promise<void> {
	for (const receipts of [...live]) await receipts.dispose();
}

export function createReceipts(adapter: UpdaterAdapter): Receipts {
	const byPath = new Map<string, DownloadReceipt>();
	const registry: Receipts = {
		record: async (receipt) => {
			const key = resolve(receipt.path);
			const previous = byPath.get(key);
			if (previous !== undefined) {
				byPath.delete(key);
				await discardTemps(adapter, previous.tempDirs);
			}
			// A `Map` keeps insertion order, so the oldest unconsumed download goes first.
			while (byPath.size >= MAX_OUTSTANDING_DOWNLOADS) {
				const oldest = byPath.keys().next().value;
				if (oldest === undefined) break;
				const evicted = byPath.get(oldest);
				byPath.delete(oldest);
				await discardTemps(adapter, evicted?.tempDirs);
			}
			byPath.set(key, receipt);
		},
		get: (path) => byPath.get(resolve(path)),
		dispose: async () => {
			const all = [...byPath.values()];
			byPath.clear();
			live.delete(registry);
			for (const receipt of all) await discardTemps(adapter, receipt.tempDirs);
		},
	};
	live.add(registry);
	hookShutdown();
	return registry;
}

/** The artifact has been moved into place; its temp dirs have no further part in the update. */
export async function discardTemps(
	adapter: UpdaterAdapter,
	dirs: readonly string[] | undefined,
): Promise<void> {
	if (adapter.removeTempDir === undefined || dirs === undefined) return;
	for (const dir of dirs) await adapter.removeTempDir(dir).catch(() => undefined);
}

/** Nothing is installed from a path this run never verified, and the refusal says why. */
export function unverifiedArtifact(path: string): UpdaterFailure {
	const message =
		`crust: updater.install refuses ${path}: no updater.download verified it in this run, ` +
		"so nothing proves these bytes are the update the app fetched";
	return { ok: false, code: "unverified-artifact", message, path };
}

/** A verified artifact that changed afterwards is refused, not installed. */
export function changedSinceDownload(
	path: string,
	actual: string,
	expected: string,
): UpdaterFailure {
	const message = `crust: updater.install: ${path} changed since download — sha256 ${actual}, verified ${expected}`;
	return { ok: false, code: "hash-mismatch", message, path };
}

/**
 * The other half of an extracted archive's receipt: the tree is the artifact that gets renamed,
 * and the zip it came from is the artifact that was signed, so both are re-checked.
 */
export function archiveChangedSinceDownload(
	path: string,
	actual: string,
	expected: string,
): UpdaterFailure {
	const message = `crust: updater.install: the archive ${path} changed since download — sha256 ${actual}, verified ${expected}`;
	return { ok: false, code: "hash-mismatch", message, path };
}
