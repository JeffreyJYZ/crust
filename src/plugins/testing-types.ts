/**
 * `crust:testing`'s public vocabulary: what every command takes, what the page answers, and the
 * native half the plugin is given.
 *
 * The namespace exists for an agent to drive a running app from inside its own page: `click` and
 * `type` dispatch ordinary DOM events in the window's own webview, so nothing posts a CGEvent and
 * no Accessibility or Screen Recording grant is ever asked for. The native half is a single
 * `evaluateJavaScript` call, which is why the adapter is one method rather than an operating-system
 * surface, a platform that cannot evaluate a script answers `not-implemented` naming the call.
 */

import type { CommandMap, NotImplemented } from "./define";
import type * as ClickTypes from "./testing-click-types.ts";
import type { DragEventResult, TestingDragCommands } from "./testing-dnd-types.ts";
import type {
	EvalResult,
	TestingEvalArgs,
	TestingEvalCommands,
} from "./testing-eval-command-types.ts";
import type {
	HoldResult,
	ReleaseResult,
	TestingHoldArgs,
	TestingReleaseArgs,
} from "./testing-hold-types.ts";
import type {
	ClickedResult,
	ConsoleResult,
	HoveredResult,
	KeyResult,
	QueryResult,
	TypedResult,
	WaitResult,
} from "./testing-result-types.ts";
import type { ScrollResult, TestingScrollCommands } from "./testing-scroll-types.ts";
import type { TestingPointerCommands } from "./testing-pointer-types.ts";
export type * from "./testing-click-types.ts";
export type * from "./testing-dnd-types.ts";
export type { EvalResult, TestingEvalArgs } from "./testing-eval-command-types.ts";
export type {
	HoldMethods,
	HoldResult,
	ReleaseResult,
	TestingHoldArgs,
	TestingReleaseArgs,
} from "./testing-hold-types.ts";
export type * from "./testing-result-types.ts";
export type * from "./testing-scroll-types.ts";
export type * from "./testing-pointer-types.ts";

/** What the platform supplies: run one script in one window's page, and answer its result. */
export interface TestingAdapter extends ClickTypes.ClickAdapter {
	/**
	 * Run `source` as an expression in the page named by `label`, and answer what it evaluated to.
	 * A label that names no open window must throw an error whose `code` is `"unknown-window"`;
	 * everything else it throws becomes `handler-error`. The page's own throw arrives as a
	 * rejection, because `-evaluateJavaScript:completionHandler:` reports it as an `NSError`.
	 */
	evaluate(label: string | undefined, source: string): Promise<unknown>;
	/** Harness-only long-lived hold of both bits; absent → `not-implemented` naming the pair. */
	hold?(label: string, ttlMs: number): Promise<HoldResult | TestingFailure>;
	release?(label: string): Promise<ReleaseResult | TestingFailure>;
}

/** The codes a `testing` command refuses with; `unknown-window` and `handler-error` are the same
 * spelling the `window` plugin uses, so a caller branches once across both namespaces. */
export type TestingCode =
	| "unknown-window"
	| "not-found"
	| "not-implemented"
	| "handler-error"
	| "occlusion-unavailable"
	| "prime-unavailable"
	| "duplicate-label"
	| "bad-request";

/** The typed failure every command answers instead of resolving `undefined`. */
export interface TestingFailure {
	readonly ok: false;
	readonly code: TestingCode;
	readonly message: string;
	/** The API a `not-implemented` answer is waiting on. */
	readonly requires?: string;
	/** Set only by the DOM test double, so a suite never reads its answers as real-page proof. */
	readonly fake?: true;
}

/** Every command takes the window it acts on. Omitted means the app's first open window. */
export interface TestingArgs {
	label?: string;
}

/** What a selector command takes: `click`, `hover`, `query` and `waitFor` share it. */
export interface TestingSelectorArgs extends TestingArgs {
	selector: string;
}

/** A point in CSS pixels inside the page, for `clickAt`. */
export interface TestingPointArgs extends TestingArgs {
	x: number;
	y: number;
}

/** `type` names a field to focus and the text to put in it. */
export interface TestingTypeArgs extends TestingSelectorArgs {
	text: string;
}

/** `key` sends one key, with the modifiers a real chord would carry. */
export interface TestingKeyArgs extends TestingArgs {
	key: string;
	modifiers?: TestingModifiers;
}

export interface TestingModifiers {
	alt?: boolean;
	ctrl?: boolean;
	meta?: boolean;
	shift?: boolean;
}

/** `waitFor` polls until the selector exists, then answers; a timeout is `not-found`. */
export interface TestingWaitArgs extends TestingSelectorArgs {
	timeoutMs?: number;
}

/** `console` reads the page's captured entries; `since` is a millisecond timestamp. */
export interface TestingConsoleArgs extends TestingArgs {
	since?: number;
}

/** What the page's own script answers. The test double marks every one of its answers `fake`. */
export type PageAnswer = (
	| ClickedResult
	| HoveredResult
	| TypedResult
	| KeyResult
	| QueryResult
	| ConsoleResult
	| ScrollResult
	| DragEventResult
	| TestingFailure
) & { readonly fake?: true };

/** The namespace's command map, so a caller reads `commands.query` as a command rather than an index. */
export interface TestingCommands
	extends
		CommandMap,
		ClickTypes.TestingWindowCommands,
		TestingScrollCommands,
		TestingPointerCommands,
		TestingDragCommands,
		TestingEvalCommands {
	click: (args: TestingSelectorArgs) => Promise<ClickedResult | TestingFailure | NotImplemented>;
	clickAt: (args: TestingPointArgs) => Promise<ClickedResult | TestingFailure | NotImplemented>;
	type: (args: TestingTypeArgs) => Promise<TypedResult | TestingFailure | NotImplemented>;
	key: (args: TestingKeyArgs) => Promise<KeyResult | TestingFailure | NotImplemented>;
	hover: (args: TestingSelectorArgs) => Promise<HoveredResult | TestingFailure | NotImplemented>;
	query: (args: TestingSelectorArgs) => Promise<QueryResult | TestingFailure | NotImplemented>;
	waitFor: (args: TestingWaitArgs) => Promise<WaitResult | TestingFailure | NotImplemented>;
	console: (args: TestingConsoleArgs) => Promise<ConsoleResult | TestingFailure | NotImplemented>;
	hold: (args: TestingHoldArgs) => Promise<HoldResult | TestingFailure | NotImplemented>;
	release: (args: TestingReleaseArgs) => Promise<ReleaseResult | TestingFailure | NotImplemented>;
}
