/**
 * The content-world subscription batcher, split from `invoke.ts` for the line cap.
 *
 * The content world owns the stream and the token, so the page world only names the events it wants.
 * Asking once per `attach` sent a message carrying the whole asked set each time and made the content
 * world re-walk every name, which is O(n²) for a page that attaches many listeners at startup (8.1.3).
 *
 * One message per tick fixes that without changing when frames arrive: the scheduler is
 * `queueMicrotask`, so a synchronous startup pass coalesces into one message that still lands before
 * any awaited frame, and a later attach sends only the names it added.
 *
 * No module-scope reference: this is serialised with `toString()` like the rest of the client, so
 * everything it needs arrives as an argument.
 */
import type { DocumentLike } from "./invoke-half.ts";

export interface BatchHooks {
	onAnswer: (status: number, reason?: string) => void;
	onEvent: (event: string, payload: unknown) => void;
	/** The relay listener is installed once, on first flush. */
	isRelayed: () => boolean;
	markRelayed: () => void;
}

export function subscribeBatch(
	scope: Record<string, any>,
	doc: DocumentLike | undefined,
	hooks: BatchHooks,
): { ask: (event: string) => void } {
	let pending: string[] = [];
	let scheduled = false;
	const flush = () => {
		scheduled = false;
		if (pending.length === 0) return;
		const fresh = pending;
		pending = [];
		const emit = doc?.dispatchEvent;
		if (typeof emit !== "function" || typeof scope.CustomEvent !== "function") return;
		if (!hooks.isRelayed()) {
			hooks.markRelayed();
			doc?.addEventListener?.("crust:evt", (message: any) => {
				let frame: any;
				try {
					frame = JSON.parse(message?.detail);
				} catch {
					return;
				}
				if (typeof frame?.event !== "string") return;
				if (frame.event === "crust:ready") hooks.onAnswer(200);
				hooks.onEvent(frame.event, frame.data);
			});
		}
		emit.call(doc, new scope.CustomEvent("crust:sub", { detail: JSON.stringify(fresh) }));
	};
	return {
		ask(event: string) {
			pending.push(event);
			if (scheduled) return;
			scheduled = true;
			const schedule = scope.queueMicrotask ?? globalThis.queueMicrotask;
			if (typeof schedule === "function") schedule(flush);
			else flush();
		},
	};
}
