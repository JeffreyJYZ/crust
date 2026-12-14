/**
 * `testing.eval` vocabulary: one expression, whether to wait for its promise, and the answer.
 *
 * The success answer is `{ ok: true, value }`. A failure is the namespace's typed refusal, the
 * same `{ ok: false, code, message }` every other command answers, carrying `error` and `value`
 * too so the page's own reason is readable: the client transport raises it, which is what a
 * refusal means in this namespace.
 */

import type { NotImplemented } from "./define.ts";
import type { TestingArgs, TestingFailure } from "./testing-types.ts";

export interface TestingEvalArgs extends TestingArgs {
	expression: string;
	/** Wait for a returned promise. False refuses one by name instead of answering undefined. */
	awaitPromise?: boolean;
}

/** The answer a successful expression gives; `value` is its JSON-serialisable result. */
export interface EvalValue {
	ok: true;
	value: unknown;
	/** Set only by the DOM test double, so a suite never reads its answers as real-page proof. */
	fake?: true;
}

/** A success, or the typed refusal a throw, a refused promise and an oversized answer answer. */
export type EvalResult = EvalValue | (TestingFailure & { value: null; error: string });

export interface TestingEvalCommands {
	eval: (args: TestingEvalArgs) => Promise<EvalResult | TestingFailure | NotImplemented>;
}
