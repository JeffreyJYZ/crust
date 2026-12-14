/**
 * The typed page verbs a driven test run uses, over one bridge connection.
 *
 * The verb list is exactly what the shipped `testing` plugin declares
 * (`src/plugins/testing-types.ts`), plus `window:capture`: click, clickAt,
 * type, key, hover, scroll, query, waitFor, console. Argument shapes are
 * the plugin's own (`TestingSelectorArgs` and kin); each helper only binds
 * the page's label when the caller does not name another window.
 *
 * `capture(label?)` sends no `prime` and no `ignoreOcclusion`: an off-Space
 * window composites without them, so the per-call flags are not the
 * client's to add. `drive` and `capture` are also exposed as the two
 * objects a generated runner entry injects: `drive.click(...)` and
 * `capture("main")` / `capture.waitForText(...)`.
 */

import type {
	ClickedResult,
	ConsoleResult,
	HoveredResult,
	KeyResult,
	QueryResult,
	ScrollResult,
	TestingModifiers,
	TestingScrollArgs,
	TypedResult,
	WaitResult,
} from "../plugins/testing-types.ts";
import type { WindowCaptureResult } from "../plugins/window-capture-types.ts";
import { createDragVerbs } from "./page-dnd.ts";
import type { TestConnection, TestSleep } from "./transport.ts";
import { createWaitForText } from "./wait.ts";
import { createPointerVerbs } from "./page-pointer.ts";

export type { WaitForTextOptions } from "./wait.ts";
export type { DragEventOptions, EvalOptions } from "./page-dnd.ts";
export type { DragOptions, PointerModifierName, PointerVerbOptions } from "./page-pointer.ts";

/** The least a page factory needs: a label and a typed invoke. */
export interface PageInvoker {
	readonly label: string;
	invoke<T = unknown>(plugin: string, command: string, args?: unknown): Promise<T>;
}

export interface TestPageOptions {
	sleep?: TestSleep;
}

export interface LabelOption {
	label?: string;
}

const realSleep: TestSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wrap one connection as a typed test page. */
export function createTestPage(connection: PageInvoker, options: TestPageOptions = {}) {
	const pageSleep = options.sleep ?? realSleep;
	const labelOf = (opts?: LabelOption): string => opts?.label ?? connection.label;

	const click = (selector: string, opts?: LabelOption): Promise<ClickedResult> =>
		connection.invoke<ClickedResult>("testing", "click", { selector, label: labelOf(opts) });

	const clickAt = (x: number, y: number, opts?: LabelOption): Promise<ClickedResult> =>
		connection.invoke<ClickedResult>("testing", "clickAt", { x, y, label: labelOf(opts) });

	const type = (selector: string, text: string, opts?: LabelOption): Promise<TypedResult> =>
		connection.invoke<TypedResult>("testing", "type", {
			selector,
			text,
			label: labelOf(opts),
		});

	const key = (
		name: string,
		opts?: LabelOption & { modifiers?: TestingModifiers },
	): Promise<KeyResult> =>
		connection.invoke<KeyResult>("testing", "key", {
			key: name,
			...(opts?.modifiers === undefined ? {} : { modifiers: opts.modifiers }),
			label: labelOf(opts),
		});

	const hover = (selector: string, opts?: LabelOption): Promise<HoveredResult> =>
		connection.invoke<HoveredResult>("testing", "hover", { selector, label: labelOf(opts) });

	const { pointerDown, pointerMove, pointerUp, drag } = createPointerVerbs(connection, labelOf);
	const dragVerbs = createDragVerbs(connection, labelOf);

	const scroll = (args: TestingScrollArgs): Promise<ScrollResult> =>
		connection.invoke<ScrollResult>("testing", "scroll", {
			...args,
			label: args.label ?? connection.label,
		});

	const query = (selector: string, opts?: LabelOption): Promise<QueryResult> =>
		connection.invoke<QueryResult>("testing", "query", { selector, label: labelOf(opts) });

	const waitFor = (
		selector: string,
		opts?: LabelOption & { timeoutMs?: number },
	): Promise<WaitResult> =>
		connection.invoke<WaitResult>("testing", "waitFor", {
			selector,
			...(opts?.timeoutMs === undefined ? {} : { timeoutMs: opts.timeoutMs }),
			label: labelOf(opts),
		});

	const consoleLines = (opts?: LabelOption & { since?: number }): Promise<ConsoleResult> =>
		connection.invoke<ConsoleResult>("testing", "console", {
			...(opts?.since === undefined ? {} : { since: opts.since }),
			label: labelOf(opts),
		});

	const invoke = <T = unknown>(plugin: string, command: string, args?: unknown): Promise<T> =>
		connection.invoke<T>(plugin, command, args);

	const waitForText = createWaitForText(query, pageSleep);

	const capturePicture = (label?: string): Promise<WindowCaptureResult> =>
		connection.invoke<WindowCaptureResult>("window", "capture", {
			label: label ?? connection.label,
		});

	// The capture object is callable (a picture for one label) and carries
	// the observation verbs, so a runner entry can inject it as `capture`.
	const capture = Object.assign(capturePicture, {
		waitForText,
		waitFor,
		query,
		console: consoleLines,
	});

	const drive = {
		click,
		clickAt,
		type,
		key,
		hover,
		scroll,
		pointerDown,
		pointerMove,
		pointerUp,
		drag,
		...dragVerbs,
		invoke,
	};

	const page = {
		label: connection.label,
		invoke,
		click,
		clickAt,
		type,
		key,
		hover,
		pointerDown,
		pointerMove,
		pointerUp,
		drag,
		...dragVerbs,
		scroll,
		query,
		waitFor,
		waitForText,
		console: consoleLines,
		capture,
		drive,
		close: (): void => {
			const maybeClose = (connection as Partial<TestConnection>).close;
			if (typeof maybeClose === "function") maybeClose.call(connection);
		},
		page: (label: string) => {
			const sibling = (connection as Partial<TestConnection>).page;
			if (typeof sibling !== "function") {
				throw new Error(
					`crust/test: page "${connection.label}" cannot open window "${label}": ` +
						"the connection carries no sibling pages",
				);
			}
			return createTestPage(sibling.call(connection, label), options);
		},
	};
	return page;
}

export type TestPage = ReturnType<typeof createTestPage>;
