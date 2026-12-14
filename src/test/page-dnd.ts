/**
 * The drag-and-drop and eval verbs of `crust/test`, over one bridge connection.
 *
 * Argument shapes are the shipped plugin's (`TestingDragEventArgs` and `TestingEvalArgs`), and
 * each verb only binds the page's label when the caller names no other window. A drag carries an
 * optional file list, so a drop zone's own handler sees real `File` objects on the transfer.
 */

import type { DragEventResult, EvalResult, TestingDragFile } from "../plugins/testing-types.ts";

export interface LabelOption {
	label?: string;
}

/** The least a page factory needs: a label and a typed invoke. */
export interface PageInvoker {
	readonly label: string;
	invoke<T = unknown>(plugin: string, command: string, args?: unknown): Promise<T>;
}

export interface DragEventOptions extends LabelOption {
	files?: TestingDragFile[];
}

export interface EvalOptions extends LabelOption {
	awaitPromise?: boolean;
}

export function createDragVerbs(connection: PageInvoker, labelOf: (opts?: LabelOption) => string) {
	const dispatch = (
		command: string,
		x: number,
		y: number,
		opts?: DragEventOptions,
	): Promise<DragEventResult> =>
		connection.invoke<DragEventResult>("testing", command, {
			x,
			y,
			...(opts?.files === undefined ? {} : { files: opts.files }),
			label: labelOf(opts),
		});

	const dragEnter = (x: number, y: number, opts?: DragEventOptions) =>
		dispatch("dragEnter", x, y, opts);
	const dragOver = (x: number, y: number, opts?: DragEventOptions) =>
		dispatch("dragOver", x, y, opts);
	const dragLeave = (x: number, y: number, opts?: DragEventOptions) =>
		dispatch("dragLeave", x, y, opts);
	const drop = (x: number, y: number, opts?: DragEventOptions) => dispatch("drop", x, y, opts);

	const evaluate = (expression: string, opts?: EvalOptions): Promise<EvalResult> =>
		connection.invoke<EvalResult>("testing", "eval", {
			expression,
			...(opts?.awaitPromise === undefined ? {} : { awaitPromise: opts.awaitPromise }),
			label: labelOf(opts),
		});

	return { dragEnter, dragOver, dragLeave, drop, eval: evaluate };
}
