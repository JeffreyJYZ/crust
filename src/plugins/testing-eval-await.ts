/**
 * The await half of `testing.eval`: a promise cannot come back through
 * `-evaluateJavaScript:completionHandler:` (WebKit answers "JavaScript execution returned a
 * result of an unsupported type"), so the start script stores the settled answer on the page and
 * the plugin polls for it.
 *
 * Every poll is another ordinary evaluation, so it runs through the same deadline and the same
 * per-window queue; nothing here blocks the run loop.
 */

import { pause } from "./testing-args";

/** How long `awaitPromise: true` waits for the page's promise to settle. */
export const EVAL_AWAIT_TIMEOUT_MS = 30_000;

/** How often the settled answer is asked for. */
export const EVAL_POLL_MS = 25;

/** The page-side store a pending promise writes its answer into, keyed by token. */
export const EVAL_STORE = "__crustEvalAnswers";

/** Unique per call in this process; two concurrent evals never read each other's answer. */
let sequence = 0;
export function evalToken(): string {
	sequence += 1;
	return `${Date.now().toString(36)}-${sequence}`;
}

/** True when a start answer says the expression returned a promise still being waited on. */
export function isPending(raw: unknown): boolean {
	if (typeof raw !== "string") return false;
	try {
		const parsed: unknown = JSON.parse(raw);
		return (
			parsed !== null &&
			typeof parsed === "object" &&
			(parsed as { pending?: unknown }).pending === true
		);
	} catch {
		return false;
	}
}

/** Reads and removes one stored answer; `pending` when the promise has not settled yet. */
export function pollScript(token: string): string {
	const key = JSON.stringify(token);
	return `(function () {
	var store = window.${EVAL_STORE};
	if (!store || !Object.prototype.hasOwnProperty.call(store, ${key})) {
		return JSON.stringify({ pending: true });
	}
	var answer = store[${key}];
	delete store[${key}];
	return answer;
})()`;
}

/** Drops a token whose wait expired and answers the refusal, so a late settle leaks nothing. */
export function discardScript(token: string): string {
	return `(function () {
	var store = window.${EVAL_STORE};
	if (store) delete store[${JSON.stringify(token)}];
	return JSON.stringify({ ok: false, code: "handler-error", error: "the promise did not settle within ${EVAL_AWAIT_TIMEOUT_MS} ms" });
})()`;
}

/** Poll until the start script's pending answer is replaced by the promise's own answer. */
export async function awaitStoredAnswer(
	evaluate: (script: string) => Promise<unknown>,
	token: string,
	start: unknown,
): Promise<unknown> {
	if (!isPending(start)) return start;
	const started = performance.now();
	for (;;) {
		const raw = await evaluate(pollScript(token));
		if (!isPending(raw)) return raw;
		if (performance.now() - started >= EVAL_AWAIT_TIMEOUT_MS) {
			return evaluate(discardScript(token));
		}
		await pause(EVAL_POLL_MS);
	}
}
