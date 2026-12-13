/**
 * The answers `crust:testing` reads back from a page, one interface per command, plus the mark the
 * DOM test double adds. Split from `testing-types.ts` so neither file passes the line cap, and
 * re-exported there so a caller keeps one import path for the whole namespace.
 */

import type { TestingModifiers } from "./testing-types.ts";

/** The DOM test double marks every answer; a real page never sets this. */
export interface FakeMarkedAnswer {
	readonly fake?: true;
}

export interface ClickedResult extends FakeMarkedAnswer {
	readonly ok: true;
	/** True only when a listener on the element observed the dispatched click event. */
	readonly clicked: boolean;
	/** True only when an event was actually observed, so a click was never merely assumed. */
	readonly verified: boolean;
}

export interface HoveredResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly hovered: true;
}

/** What the field holds after `type`, read back, never assumed. */
export interface TypedResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly value: string;
}

export interface KeyResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly key: string;
	readonly modifiers: Required<TestingModifiers>;
	/** The tag the event was dispatched on: the focused element, or `body` when nothing is. */
	readonly target: string;
}

/** The page as `query` reads it: presence, visibility, geometry, text, value and attributes. */
export interface QueryResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly exists: boolean;
	readonly visible: boolean;
	readonly rect: { x: number; y: number; width: number; height: number };
	readonly text: string;
	/** `null` when the element has no value at all, so `""` stays distinguishable. */
	readonly value: string | null;
	readonly attributes: Record<string, string>;
}

export interface WaitResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly found: true;
	readonly waitedMs: number;
}

/** One captured console line, as the page tap recorded it. */
export interface ConsoleEntry {
	readonly level: string;
	readonly args: readonly string[];
	readonly at: number;
}

export interface ConsoleResult extends FakeMarkedAnswer {
	readonly ok: true;
	/** False when the page-world tap is absent: the caller learns why instead of reading `[]`. */
	readonly hooked: boolean;
	readonly entries: readonly ConsoleEntry[];
	/**
	 * Whether the window's own document has arrived. False means the webview still holds its
	 * initial about:blank, where a document-start tap cannot exist yet, so `testing.console` waits
	 * instead of refusing. Never sent on the hooked answer.
	 */
	readonly live?: boolean;
}

export interface PointerResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly down?: true;
	readonly moved?: true;
	readonly up?: true;
}

export interface DragResult extends FakeMarkedAnswer {
	readonly ok: true;
	readonly dragged?: true;
}
