/**
 * `testing.pointer*` and `testing.drag` vocabulary.
 */
import type { NotImplemented } from "./define";
import type { TestingFailure } from "./testing-types.ts";
import type { TestingArgs } from "./testing-types.ts";
import type { PointerResult, DragResult } from "./testing-result-types.ts";

export interface TestingPointerArgs extends TestingArgs {
	x: number;
	y: number;
	button?: number;
	buttons?: number;
	pointerId?: number;
	steps?: number;
}

export interface TestingDragArgs extends TestingArgs {
	from: { x: number; y: number };
	to: { x: number; y: number };
	steps?: number;
	button?: number;
}

export interface TestingPointerCommands {
	pointerDown: (args: TestingPointerArgs) => Promise<PointerResult | TestingFailure | NotImplemented>;
	pointerMove: (args: TestingPointerArgs) => Promise<PointerResult | TestingFailure | NotImplemented>;
	pointerUp: (args: TestingPointerArgs) => Promise<PointerResult | TestingFailure | NotImplemented>;
	drag: (args: TestingDragArgs) => Promise<DragResult | TestingFailure | NotImplemented>;
}
