import type {
	DragResult,
	PointerResult,
} from "../plugins/testing-types.ts";
export interface LabelOption {
	label?: string;
}

export interface PageInvoker {
	readonly label: string;
	invoke<T = unknown>(plugin: string, command: string, args?: unknown): Promise<T>;
}

export function createPointerVerbs(
	connection: PageInvoker,
	labelOf: (opts?: LabelOption) => string,
) {
	const pointerDown = (x: number, y: number, opts?: LabelOption & { button?: number; buttons?: number; pointerId?: number }): Promise<PointerResult> =>
		connection.invoke<PointerResult>("testing", "pointerDown", {
			x,
			y,
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.buttons === undefined ? {} : { buttons: opts.buttons }),
			...(opts?.pointerId === undefined ? {} : { pointerId: opts.pointerId }),
			label: labelOf(opts),
		});

	const pointerMove = (x: number, y: number, opts?: LabelOption & { button?: number; buttons?: number; pointerId?: number; steps?: number }): Promise<PointerResult> =>
		connection.invoke<PointerResult>("testing", "pointerMove", {
			x,
			y,
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.buttons === undefined ? {} : { buttons: opts.buttons }),
			...(opts?.pointerId === undefined ? {} : { pointerId: opts.pointerId }),
			...(opts?.steps === undefined ? {} : { steps: opts.steps }),
			label: labelOf(opts),
		});

	const pointerUp = (x: number, y: number, opts?: LabelOption & { button?: number; buttons?: number; pointerId?: number }): Promise<PointerResult> =>
		connection.invoke<PointerResult>("testing", "pointerUp", {
			x,
			y,
			...(opts?.button === undefined ? {} : { button: opts.button }),
			...(opts?.buttons === undefined ? {} : { buttons: opts.buttons }),
			...(opts?.pointerId === undefined ? {} : { pointerId: opts.pointerId }),
			label: labelOf(opts),
		});

	const drag = (from: { x: number; y: number }, to: { x: number; y: number }, opts?: LabelOption & { steps?: number; button?: number }): Promise<DragResult> =>
		connection.invoke<DragResult>("testing", "drag", {
			from,
			to,
			...(opts?.steps === undefined ? {} : { steps: opts.steps }),
			...(opts?.button === undefined ? {} : { button: opts.button }),
			label: labelOf(opts),
		});

	return { pointerDown, pointerMove, pointerUp, drag };
}
