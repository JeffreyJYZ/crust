/**
 * `testing.pointer*` and `testing.drag` vocabulary.
 */
import type { NotImplemented } from "./define";
import type { TestingFailure } from "./testing-types.ts";
import type { TestingArgs } from "./testing-types.ts";
import type { PointerResult, DragResult } from "./testing-result-types.ts";

/** One held modifier on a pointer verb. `"control"` and `"option"` alias `"ctrl"` and `"alt"`. */
export type TestingModifierName = "shift" | "meta" | "ctrl" | "alt" | "control" | "option";

export interface TestingPointerArgs extends TestingArgs {
	x: number;
	y: number;
	button?: number;
	buttons?: number;
	pointerId?: number;
	steps?: number;
	modifiers?: TestingModifierName[];
}

export interface TestingDragArgs extends TestingArgs {
	from: { x: number; y: number };
	to: { x: number; y: number };
	steps?: number;
	button?: number;
	modifiers?: TestingModifierName[];
}

export interface TestingPointerCommands {
	pointerDown: (
		args: TestingPointerArgs,
	) => Promise<PointerResult | TestingFailure | NotImplemented>;
	pointerMove: (
		args: TestingPointerArgs,
	) => Promise<PointerResult | TestingFailure | NotImplemented>;
	pointerUp: (
		args: TestingPointerArgs,
	) => Promise<PointerResult | TestingFailure | NotImplemented>;
	drag: (args: TestingDragArgs) => Promise<DragResult | TestingFailure | NotImplemented>;
}
