/**
 * `testing.dragEnter` / `dragOver` / `dragLeave` / `drop` vocabulary: the files a synthetic drag
 * carries and what the page's own handlers decided about the event.
 */

import type { NotImplemented } from "./define.ts";
import type { TestingArgs, TestingFailure } from "./testing-types.ts";

/** The four DOM drag types, one command each, in the order a real drag sends them. */
export type DragEventName = "dragEnter" | "dragOver" | "dragLeave" | "drop";

/** One file in a synthetic drag. `base64` is its content; absent is an empty file. */
export interface TestingDragFile {
	name: string;
	type?: string;
	base64?: string;
}

export interface TestingDragEventArgs extends TestingArgs {
	x: number;
	y: number;
	files?: TestingDragFile[];
}

/** The element under the point, as the event saw it. */
export interface DragPoint {
	tag: string;
	id: string;
	class: string;
	/** Its `data-*` attributes only, so a visual state is assertable without a screenshot. */
	data: Record<string, string>;
}

export interface DragEventResult {
	ok: true;
	/** The DOM event type that was dispatched: `dragenter`, `dragover`, `dragleave` or `drop`. */
	type: string;
	/** The event's own flag after dispatch: true when a handler called `preventDefault`. */
	defaultPrevented: boolean;
	target: DragPoint;
	/** How many files the `DataTransfer` held. */
	files: number;
	/** Set only by the DOM test double, so a suite never reads its answers as real-page proof. */
	fake?: true;
}

export interface TestingDragCommands {
	dragEnter: (
		args: TestingDragEventArgs,
	) => Promise<DragEventResult | TestingFailure | NotImplemented>;
	dragOver: (
		args: TestingDragEventArgs,
	) => Promise<DragEventResult | TestingFailure | NotImplemented>;
	dragLeave: (
		args: TestingDragEventArgs,
	) => Promise<DragEventResult | TestingFailure | NotImplemented>;
	drop: (
		args: TestingDragEventArgs,
	) => Promise<DragEventResult | TestingFailure | NotImplemented>;
}
