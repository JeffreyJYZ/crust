/**
 * The download queue: the rows, the settled-row cap, and which window each row reports to (B3).
 *
 * Those three belong together because they share one lifetime — a row's emitter must be forgotten
 * exactly when the row is. A native finish arrives on one process-wide delegate sink with no request
 * behind it, so the plugin cannot look up "whose download is this" at emit time; the binding made
 * when the download started is the only correct answer.
 */
import type { PluginContext } from "./define.ts";
import type { DownloadEntry } from "./downloads-types.ts";

/**
 * How many settled rows `list()` keeps before a caller has read them. Live rows are never evicted:
 * a caller is waiting on them. A named cap keeps the number and its test in step.
 */
export const MAX_FINISHED_DOWNLOADS = 64;

/**
 * How many *read* settled rows are kept. A caller that holds an id still gets `path` from it, so
 * these are receipts rather than cache, and the bound exists only so a long-running app cannot keep
 * every finished row forever. Far larger than the unread cap because the real memory is a path string.
 */
export const MAX_HELD_DOWNLOADS = 1024;

export interface DownloadQueue {
	/** Every row, live and settled, in insertion order. */
	readonly entries: Map<string, DownloadEntry>;
	/** Bind `id` to the context that started it, before its first event. */
	bind(id: string, ctx: PluginContext): void;
	/** Send one event through that download's own emitter; `fallback` for a host-created row. */
	speak(id: string, event: string, entry: DownloadEntry, fallback?: PluginContext["emit"]): void;
	/**
	 * Drop the oldest settled rows past the cap, never a row that is still downloading.
	 * Answers how many rows went, so the caller can tell a page that a receipt it may hold is gone.
	 */
	prune(): number;
	/** Mark every row as read by a caller, so `prune` treats them as receipts rather than cache. */
	observe(): void;
}

export function downloadQueue(): DownloadQueue {
	const entries = new Map<string, DownloadEntry>();
	const emitters = new Map<string, PluginContext["emit"]>();
	return {
		entries,
		bind(id, ctx) {
			emitters.set(id, ctx.emit);
		},
		speak(id, event, entry, fallback) {
			const send = emitters.get(id) ?? fallback;
			send?.(event, { ...entry });
		},
		observe() {
			for (const entry of entries.values()) entry.observed = true;
		},
		prune() {
			// A settled row a caller has read is a receipt: `path` is the only handle to the file, so
			// eviction would lose the record of what was written. The two populations are capped
			// apart: an unread row goes at 64, a read one only past the much larger held bound.
			const settled = [...entries.values()].filter((entry) => entry.status !== "downloading");
			let evicted = 0;
			const drop = (rows: DownloadEntry[], excess: number): void => {
				for (const entry of rows) {
					if (excess <= 0) return;
					entries.delete(entry.id);
					// The row is gone, so its emitter goes with it: keeping the closure keeps a whole
					// page context (and its window's authority) reachable for the process lifetime.
					emitters.delete(entry.id);
					excess--;
					evicted++;
				}
			};
			const unread = settled.filter((entry) => !entry.observed);
			const held = settled.filter((entry) => entry.observed);
			drop(unread, unread.length - MAX_FINISHED_DOWNLOADS);
			drop(held, held.length - MAX_HELD_DOWNLOADS);
			return evicted;
		},
	};
}
