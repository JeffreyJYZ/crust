/**
 * The C block tables a window close and a quit both have to empty, in one value so the two paths
 * cannot drift. Split from `platform.ts` at the line cap, and along a real seam: the platform owns
 * the pump, while which tables exist is a fact about the shim's units.
 */
import { drainDownloadBlocks } from "./downloads-ffi.ts";
import { drainFindBlocks } from "./find-unit.ts";
import { drainSnapshotBlocks } from "./snapshot-unit.ts";

/** The keys `createWindowStore` reads. */
export const CLOSE_DRAINS = {
	snapshot: drainSnapshotBlocks,
	find: drainFindBlocks,
	downloads: drainDownloadBlocks,
};

/** The same three tables under the names `runQuit` reads, for the teardown that stops the pump. */
export const QUIT_DRAINS = {
	drainSnapshot: drainSnapshotBlocks,
	drainFind: drainFindBlocks,
	drainDownloads: drainDownloadBlocks,
};
