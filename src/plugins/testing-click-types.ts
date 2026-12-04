/**
 * `testing.clickWindow`'s vocabulary: a point in the window's own coordinates and the answer that
 * says whether the surface navigated.
 *
 * The command posts a real mouse down/up through `-[NSWindow sendEvent:]`; it never moves the
 * cursor and never activates the app. The answer is the surface's URL before and after, so a
 * caller reads a navigation rather than a claim that a click "happened".
 */

import type { NotImplemented } from "./define";
import type { TestingFailure } from "./testing-types";

/** A point in window coordinates (origin bottom-left, the content view's system). */
export interface TestingWindowClickArgs {
	label?: string;
	x: number;
	y: number;
}

export interface TestingMakeKeyArgs {
	label?: string;
}

export interface MakeKeyResult {
	readonly ok: true;
	readonly wasKey: boolean;
	readonly isKey: boolean;
	readonly fake?: true;
}

/** What the surface reported: the URL it had, the URL it has, and whether they differ. */
export interface WindowClickResult {
	readonly ok: true;
	readonly before: string;
	readonly after: string;
	readonly changed: boolean;
	/** The page's own `document.hasFocus()`, read after the event. */
	readonly hasFocus: boolean;
	/** The class name of the view `hitTest:` returned for the posted point. */
	readonly hitView: string;
	/** True when that view is the webview the command targeted. */
	readonly hitIsTarget: boolean;
	readonly fake?: true;
}

/** The native half the command needs; absent → `not-implemented` naming the pair. */
export interface ClickAdapter {
	/** The surface's size in window points, or null when the label names no open surface. */
	windowBounds?(label: string | undefined): { width: number; height: number } | null;
	clickWindow?(
		label: string | undefined,
		x: number,
		y: number,
	): Promise<WindowClickResult | TestingFailure>;
	makeKey?(
		label: string | undefined,
	): Promise<MakeKeyResult | TestingFailure>;
}
/**
 * The window-targeted commands, kept out of `testing-types.ts` so that file stays under the line
 * cap: the namespace interface composes this map with the rest.
 */
export interface TestingWindowCommands {
	clickWindow: (
		args: TestingWindowClickArgs,
	) => Promise<WindowClickResult | TestingFailure | NotImplemented>;
	makeKey: (args: TestingMakeKeyArgs) => Promise<MakeKeyResult | TestingFailure | NotImplemented>;
}
