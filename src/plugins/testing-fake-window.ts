/**
 * The fake page's `window` scroll state: the four members `testing.scroll`'s script reads and
 * calls. Kept apart from `testing-fake-dom.ts` so each file stays inside the line cap.
 *
 * A real window clamps at zero and cannot scroll past the document, which is the one behaviour
 * worth reproducing here: a negative `by` therefore stops at the start of the page rather than
 * reporting a position a browser could never show.
 */

import type { FakeDocument } from "./testing-fake-document.ts";

export interface FakeScrollWindow extends Record<string, unknown> {
	scrollX: number;
	scrollY: number;
	scrollBy(x?: number, y?: number): void;
	scrollTo(x?: number, y?: number): void;
}

/** A window over one document: `scrollTo` also clamps at the document's own height. */
export function fakeWindow(document: FakeDocument): FakeScrollWindow {
	const state = document.scroll;
	const height = (): number =>
		Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
	const clamp = (value: number): number => Math.max(0, Math.min(value, height()));
	return {
		get scrollX(): number {
			return state.x;
		},
		get scrollY(): number {
			return state.y;
		},
		scrollBy(x = 0, y = 0): void {
			state.x = clamp(state.x + x);
			state.y = clamp(state.y + y);
		},
		scrollTo(x = 0, y = 0): void {
			state.x = clamp(x);
			state.y = clamp(y);
		},
	};
}
