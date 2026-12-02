/**
 * The one native event sink `crust:downloads` installs: WebKit's finish/fail callback, with the two
 * invariants the plugin documents and the adapter cannot enforce.
 *
 * A late event for a settled row must not resurrect it, and two finished rows must never share a
 * `path` — `path` is the only handle to the file, so a duplicate makes the second download
 * unreachable and every later `cancel` ambiguous. Kept apart from `downloads.ts` so the command
 * registry stays under the repo's 200-line cap.
 */

import { removePartialFile } from "./downloads-partial.ts";
import type { DownloadEntry, DownloadsAdapter } from "./downloads-types.ts";

export interface SinkDeps {
	adapter: DownloadsAdapter | undefined;
	entries: Map<string, DownloadEntry>;
	/** Speak for the row's own window, or the host's if the row has none. */
	speak(id: string, event: string, entry: DownloadEntry): void;
	/** Prune the settled rows and tell the page if any receipt went. */
	forgotten(): void;
}

/** Whether another finished row already claims `path`. */
export function pathTaken(entries: Map<string, DownloadEntry>, id: string, path: string): boolean {
	for (const other of entries.values()) {
		if (other.id !== id && other.status === "finished" && other.path === path) return true;
	}
	return false;
}

/** The sink `adapter.install` takes. Pure of the plugin's own state beyond what `deps` carries. */
export function nativeSink(
	deps: SinkDeps,
): (event: { kind: "finished" | "failed"; id: string; text: string }) => void {
	const { adapter, entries, speak, forgotten } = deps;
	return (event) => {
		const entry = entries.get(event.id);
		// A cancelled or already-finished entry is settled: a late native event must not resurrect it,
		// and WebKit does report a cancelled download as an error.
		if (!entry || entry.status !== "downloading") return;
		if (event.kind === "finished") {
			if (pathTaken(entries, event.id, event.text)) {
				removePartialFile(adapter, event.id);
				entry.status = "failed";
				entry.error = `duplicate-destination: ${event.text}`;
				speak(event.id, "download:failed", entry);
				forgotten();
				return;
			}
			entry.status = "finished";
			entry.progress = 1;
			entry.path = event.text;
			speak(event.id, "download:finished", entry);
			forgotten();
			return;
		}
		removePartialFile(adapter, event.id);
		entry.status = "failed";
		entry.error = event.text;
		speak(event.id, "download:failed", entry);
		forgotten();
	};
}
