import type { DragResult, PointerResult, TestingModifierName } from "../plugins/testing-types.ts";
export interface LabelOption {
	label?: string;
}

/** The held modifiers one pointer verb carries; unknown names refuse at the plugin by name. */
export type PointerModifierName = TestingModifierName;

export interface PointerVerbOptions extends LabelOption {
	button?: number;
	buttons?: number;
	pointerId?: number;
	modifiers?: TestingModifierName[];
}

export interface DragOptions extends LabelOption {
	steps?: number;
	button?: number;
	modifiers?: TestingModifierName[];
}

export interface PageInvoker {
	readonly label: string;
	invoke<T = unknown>(plugin: string, command: string, args?: unknown): Promise<T>;
}

export function createPointerVerbs(
	connection: PageInvoker,
	labelOf: (opts?: LabelOption) => string,
) {
	const pointerDown = (x: number, y: number, opts?: PointerVerbOptions): Promise<PointerResult> =>
		connection.invoke<PointerResult>("testing", "pointerDown", {
			x,
			y,
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.buttons === undefined ? {} : { buttons: opts.buttons }),
			...(opts?.pointerId === undefined ? {} : { pointerId: opts.pointerId }),
			...(opts?.modifiers === undefined ? {} : { modifiers: opts.modifiers }),
			label: labelOf(opts),
		});

	const pointerMove = (
		x: number,
		y: number,
		opts?: PointerVerbOptions & { steps?: number },
	): Promise<PointerResult> =>
		connection.invoke<PointerResult>("testing", "pointerMove", {
			x,
			y,
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.buttons === undefined ? {} : { buttons: opts.buttons }),
			...(opts?.pointerId === undefined ? {} : { pointerId: opts.pointerId }),
			...(opts?.steps === undefined ? {} : { steps: opts.steps }),
			...(opts?.modifiers === undefined ? {} : { modifiers: opts.modifiers }),
			label: labelOf(opts),
		});

	const pointerUp = (x: number, y: number, opts?: PointerVerbOptions): Promise<PointerResult> =>
		connection.invoke<PointerResult>("testing", "pointerUp", {
			x,
			y,
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.buttons === undefined ? {} : { buttons: opts.buttons }),
			...(opts?.pointerId === undefined ? {} : { pointerId: opts.pointerId }),
			...(opts?.modifiers === undefined ? {} : { modifiers: opts.modifiers }),
			label: labelOf(opts),
		});

	const drag = (
		from: { x: number; y: number },
		to: { x: number; y: number },
		opts?: DragOptions,
	): Promise<DragResult> =>
		connection.invoke<DragResult>("testing", "drag", {
			from,
			to,
			...(opts?.steps === undefined ? {} : { steps: opts.steps }),
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.modifiers === undefined ? {} : { modifiers: opts.modifiers }),
			label: labelOf(opts),
		});

	return { pointerDown, pointerMove, pointerUp, drag };
}
