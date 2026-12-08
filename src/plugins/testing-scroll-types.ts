/**
 * `testing.scroll`'s vocabulary: the three ways to move a page and the position it answers with.
 *
 * Split from `testing-types.ts` so neither file passes the line cap, and re-exported there, so a
 * caller keeps one import path for the whole namespace.
 */

import type { NotImplemented } from "./define";
import type { FakeMarkedAnswer, TestingFailure } from "./testing-types";

/** A delta in CSS pixels, either axis optional; negative scrolls back. */
export interface TestingScrollBy {
	x?: number;
	y?: number;
}

/** The ends of the page a caller may jump to. A smooth scroll is deliberately absent: it returns
 * before it finishes, so the answer would be a position the page had not reached yet. */
export type TestingScrollTo = "top" | "bottom";

/** Exactly one of `by`, `to` and `selector` is given; none or two is refused naming the key. */
export interface TestingScrollArgs {
	label?: string;
	by?: TestingScrollBy;
	to?: TestingScrollTo;
	selector?: string;
}

/** Where the page ended up, read back from the window rather than assumed from the request. */
export interface ScrollResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly x: number;
	readonly y: number;
}

export interface TestingScrollCommands {
	scroll: (args: TestingScrollArgs) => Promise<ScrollResult | TestingFailure | NotImplemented>;
}
