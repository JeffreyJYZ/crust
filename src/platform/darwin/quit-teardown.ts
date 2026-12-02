/**
 * What must settle before the process leaves.
 *
 * `quit()` stops the pump and calls `process.exit(0)`, so a WebKit completion already queued never
 * runs: capture and find are promises settled only by that callback, and an `await` chain in a page
 * would die with the process instead of with an error. Their C block tables also leak, because the
 * callback that frees an entry is the one that will never arrive.
 *
 * The order matters: settle the promises first (so an awaiting caller sees a rejection naming this
 * teardown), then drain the C tables only once no callback can still be dispatched, then hide the
 * preview panel, whose own teardown is a pump poll and a window-close hook that a quit never reaches.
 */
import { abandonFind } from "./find.ts";
import { previewQuit } from "./preview.ts";
import { abandonSnapshot } from "./snapshot-take.ts";

/** Why a pending capture or search ended: the sentence a rejection carries. */
export const QUIT_REASON = "the app is quitting";

export interface QuitTeardownReport {
	/** 1 when an awaiting capture was rejected by this call. */
	snapshot: boolean;
	find: boolean;
	preview: boolean;
	/** 1 when the C side of each unit emptied its in-flight table. */
	blocks: boolean;
}

/** Optional C drains, so a platform without the units (or a test) needs no shim. */
export interface QuitDrains {
	drainSnapshot?: () => boolean;
	drainFind?: () => boolean;
	/** Abandons every in-flight download and returns its slot and start block to the tables. */
	drainDownloads?: () => boolean;
	/** Hides the preview panel; defaults to the darwin one, and a test supplies a fake. */
	preview?: () => boolean;
}

/**
 * Settle everything that can never settle on its own. Idempotent: a second quit finds nothing
 * pending, which is why every step returns whether it had work.
 */
export function settleForQuit(drains: QuitDrains = {}): QuitTeardownReport {
	let preview = false;
	try {
		preview = (drains.preview ?? previewQuit)();
	} catch {
		// A platform without the panel unit has nothing to hide.
	}
	const report: QuitTeardownReport = {
		snapshot: abandonSnapshot(QUIT_REASON),
		find: abandonFind(QUIT_REASON),
		preview,
		blocks: false,
	};
	let drained = true;
	try {
		if (drains.drainSnapshot !== undefined && !drains.drainSnapshot()) drained = false;
	} catch {
		drained = false;
	}
	try {
		if (drains.drainFind !== undefined && !drains.drainFind()) drained = false;
	} catch {
		drained = false;
	}
	try {
		// Downloads last: its slots are the same 32-entry table a start reserves from, so a table left
		// occupied is the one leak an exiting process still holds a count for.
		if (drains.drainDownloads !== undefined && !drains.drainDownloads()) drained = false;
	} catch {
		drained = false;
	}
	report.blocks = drained;
	return report;
}
