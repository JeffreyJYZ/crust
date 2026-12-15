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

/** The result of trying to claim one verified receipt for an install. */
export type ClaimResult =
	| { readonly kind: "claimed"; readonly receipt: DownloadReceipt }
	| { readonly kind: "missing" }
	| { readonly kind: "busy" };

export interface Receipts {
	record(receipt: DownloadReceipt): Promise<void>;
	/** The receipt `download` recorded for exactly this path, if this run recorded one. */
	get(path: string): DownloadReceipt | undefined;
	/** Claim the receipt before any await, so two installs cannot both verify and replace. */
	claim(path: string): ClaimResult;
	/** Give an unlanded claim back, so a retry may install the same verified artifact. */
	release(path: string): void;
	/** Remove a receipt whose install landed; it is no longer verified for another install. */
	consume(path: string): void;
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
	const claimed = new Set<string>();
	const registry: Receipts = {
		record: async (receipt) => {
			const key = resolve(receipt.path);
			const previous = byPath.get(key);
			if (previous !== undefined) {
				byPath.delete(key);
				await discardTemps(adapter, previous.tempDirs);
			}
			// A `Map` keeps insertion order, so the oldest unconsumed download goes first. A
			// claimed receipt is mid-install, so evicting it would delete the artifact in use.
			while (byPath.size >= MAX_OUTSTANDING_DOWNLOADS) {
				const oldest = [...byPath.keys()].find((candidate) => !claimed.has(candidate));
				if (oldest === undefined) break;
				const evicted = byPath.get(oldest);
				byPath.delete(oldest);
				await discardTemps(adapter, evicted?.tempDirs);
			}
			byPath.set(key, receipt);
		},
		get: (path) => byPath.get(resolve(path)),
		claim: (path) => {
			const key = resolve(path);
			const receipt = byPath.get(key);
			if (receipt === undefined) return { kind: "missing" };
			if (claimed.has(key)) return { kind: "busy" };
			claimed.add(key);
			return { kind: "claimed", receipt };
		},
		release: (path) => {
			claimed.delete(resolve(path));
		},
		consume: (path) => {
			const key = resolve(path);
			byPath.delete(key);
			claimed.delete(key);
		},
		dispose: async () => {
			const all = [...byPath.values()];
			byPath.clear();
			claimed.clear();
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

/** A second install of a receipt this run is already installing, refused before it touches disk. */
export interface InstallInProgressFailure {
	readonly ok: false;
	readonly code: "install-in-progress";
	readonly message: string;
	readonly path: string;
	readonly appPath: string;
}

export function installInProgress(path: string, appPath: string): InstallInProgressFailure {
	const message =
		`crust: updater.install: ${path} is already being installed into ${appPath} by this run; ` +
		"a second concurrent install of one verified artifact is refused";
	return { ok: false, code: "install-in-progress", message, path, appPath };
}

/** A verified artifact that changed afterwards is refused, not installed. */
export function changedSinceDownload(
	path: string,
	actual: string,
	expected: string,
): UpdaterFailure {
	const message = `crust: updater.install: ${path} changed since download, sha256 ${actual}, verified ${expected}`;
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
	const message = `crust: updater.install: the archive ${path} changed since download, sha256 ${actual}, verified ${expected}`;
	return { ok: false, code: "hash-mismatch", message, path };
}
