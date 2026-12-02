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
 * How many settled rows `list()` keeps. Live rows are never evicted: a caller is waiting on them.
 * A named cap keeps the number and its test in step.
 */
export const MAX_FINISHED_DOWNLOADS = 64;

export interface DownloadQueue {
	/** Every row, live and settled, in insertion order. */
	readonly entries: Map<string, DownloadEntry>;
	/** Bind `id` to the context that started it, before its first event. */
	bind(id: string, ctx: PluginContext): void;
	/** Send one event through that download's own emitter; `fallback` for a host-created row. */
	speak(id: string, event: string, entry: DownloadEntry, fallback?: PluginContext["emit"]): void;
	/** Drop the oldest settled rows past the cap, never a row that is still downloading. */
	prune(): void;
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
		prune() {
			let settled = 0;
			for (const entry of entries.values()) if (entry.status !== "downloading") settled++;
			let excess = settled - MAX_FINISHED_DOWNLOADS;
			if (excess <= 0) return;
			for (const [id, entry] of entries) {
				if (excess === 0) break;
				if (entry.status === "downloading") continue;
				entries.delete(id);
				// The row is gone, so its emitter goes with it: keeping the closure keeps a whole
				// page context (and its window's authority) reachable for the process lifetime.
				emitters.delete(id);
				excess--;
			}
		},
	};
}
