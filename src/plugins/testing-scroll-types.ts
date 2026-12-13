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

/** A point in CSS pixels from the viewport's top-left, for a wheel at that point. Both axes are
 * required: a wheel needs somewhere to land, and a missing axis defaulting to an edge would fire
 * at a place the caller never named. */
export interface TestingScrollAt {
	x: number;
	y: number;
}

/** Wheel events dispatched when `steps` is omitted: enough that a handler ignoring one jump still
 * sees motion, few enough that a run stays one script evaluation. */
export const DEFAULT_WHEEL_STEPS = 3;

/**
 * Exactly one of `by`, `to`, `selector` and `at` is given; none or two is refused naming the key,
 * and an element form plus a point form is two. `deltaX`, `deltaY` and `steps` belong to `at`
 * alone: given without it they are refused by name rather than silently dropped.
 */
export interface TestingScrollArgs {
	label?: string;
	by?: TestingScrollBy;
	to?: TestingScrollTo;
	selector?: string;
	at?: TestingScrollAt;
	deltaX?: number;
	deltaY?: number;
	steps?: number;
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
