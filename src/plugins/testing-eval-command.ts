/**
 * `testing.eval`: one expression in the page, answered as a value.
 *
 * The command goes through the same `evaluate` the drive verbs use, so it inherits the eval
 * deadline, the per-window queue and the `unknown-window` refusal rather than growing a second
 * timeout. The expression is compiled as part of the script source, never handed to `eval`: the
 * served page's CSP is `script-src 'self' 'nonce-…'`, so an `eval` call inside the page is refused
 * while `-evaluateJavaScript:` itself is not subject to that policy.
 *
 * The page script owns the two rules a caller must plan around: a promise is refused unless
 * `awaitPromise` is set, and the serialised answer is capped. A promise is awaited by storing its
 * answer on the page and polling (see `testing-eval-await.ts`), because WebKit refuses a promise
 * as an evaluation result.
 *
 * A thrown expression is a typed refusal, not a rejected page: `{ ok: false, code, message }`
 * carrying the thrown message. That is the namespace's convention, and the client transport
 * raises it, so a test asserts it with a catch rather than a returned flag.
 */

import { CrustError } from "../bridge/errors";
import { labelOf, missing, refused } from "./testing-args";
import { EVAL_STORE, awaitStoredAnswer, evalToken } from "./testing-eval-await";
import type {
	EvalResult,
	TestingEvalArgs,
	TestingEvalCommands,
} from "./testing-eval-command-types";
import type { TestingAdapter, TestingFailure } from "./testing-types";

/** The most JSON bytes one eval answer may carry; a bigger value is refused, never truncated. */
export const EVAL_ANSWER_MAX_BYTES = 64 * 1024;

/**
 * The expression the page runs. `encode` serialises first and parses the text back, so a value
 * JSON cannot carry (a cycle, a BigInt) is an error instead of a half-written answer.
 */
export function evalScript(expression: string, awaitPromise: boolean, token: string): string {
	return `(function () {
	var encode = function (value) {
		var text;
		try {
			text = JSON.stringify(value === undefined ? null : value);
		} catch (error) {
			return JSON.stringify({ ok: false, code: "handler-error", error: "the value is not JSON-serialisable: " + String((error && error.message) || error) });
		}
		if (text === undefined) text = "null";
		var bytes = new TextEncoder().encode(text).length;
		if (bytes > ${EVAL_ANSWER_MAX_BYTES}) return JSON.stringify({ ok: false, code: "handler-error", error: "the serialised answer is " + bytes + " bytes, over the ${EVAL_ANSWER_MAX_BYTES}-byte cap" });
		return JSON.stringify({ ok: true, value: JSON.parse(text) });
	};
	try {
		var value = (
${expression}
		);
		if (value && typeof value.then === "function") {
			if (!${awaitPromise}) return JSON.stringify({ ok: false, code: "bad-request", error: "the expression returned a promise; pass awaitPromise: true" });
			var store = window.${EVAL_STORE} || (window.${EVAL_STORE} = {});
			value.then(function (resolved) {
				store[${JSON.stringify(token)}] = encode(resolved);
			}, function (error) {
				store[${JSON.stringify(token)}] = JSON.stringify({ ok: false, code: "handler-error", error: String((error && error.message) || error) });
			});
			return JSON.stringify({ pending: true });
		}
		return encode(value);
	} catch (error) {
		return JSON.stringify({ ok: false, code: "handler-error", error: String((error && error.message) || error) });
	}
})()`;
}

/** The page's JSON answer as `EvalResult`, or a `handler-error` when it is not one. */
export function readEvalAnswer(raw: unknown): EvalResult | TestingFailure {
	if (typeof raw !== "string") {
		const seen = raw === null || raw === undefined ? "nothing" : typeof raw;
		return {
			ok: false,
			code: "handler-error",
			message: `testing.eval: the page answered ${seen}, not a JSON string`,
		};
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return {
			ok: false,
			code: "handler-error",
			message: `testing.eval: the page answered non-JSON (${raw.slice(0, 120)})`,
		};
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
		return {
			ok: false,
			code: "handler-error",
			message: `testing.eval: the page answered ${JSON.stringify(parsed)}`,
		};
	}
	const answer = parsed as {
		ok?: unknown;
		value?: unknown;
		error?: unknown;
		code?: unknown;
		fake?: unknown;
	};
	const fake = answer.fake === true ? { fake: true as const } : {};
	if (answer.ok === true) {
		const text = JSON.stringify(answer.value);
		const bytes = text === undefined ? 0 : new TextEncoder().encode(text).length;
		if (bytes > EVAL_ANSWER_MAX_BYTES) {
			return refusal(
				"handler-error",
				`testing.eval: the answer is ${bytes} bytes, over the ${EVAL_ANSWER_MAX_BYTES}-byte cap`,
				fake,
			);
		}
		return { ok: true, value: answer.value, ...fake };
	}
	const error =
		typeof answer.error === "string" && answer.error.length > 0
			? answer.error
			: "the expression failed";
	const code = answer.code === "bad-request" ? "bad-request" : "handler-error";
	return refusal(code, error, fake);
}

/** One refusal in the namespace's shape, with `value`/`error` kept beside `code`/`message`. */
function refusal(
	code: "bad-request" | "handler-error",
	error: string,
	fake: { fake?: true },
): EvalResult {
	return { ok: false, code, message: error, value: null, error, ...fake };
}

export function evalCommands(native: () => TestingAdapter | undefined): TestingEvalCommands {
	return {
		eval: async (args: TestingEvalArgs) => {
			const expression = args?.expression;
			if (typeof expression !== "string" || expression.trim().length === 0) {
				throw new CrustError("bad-request", 'testing.eval needs a non-empty "expression"');
			}
			if (args.awaitPromise !== undefined && typeof args.awaitPromise !== "boolean") {
				throw new CrustError(
					"bad-request",
					'testing.eval "awaitPromise" must be a boolean',
				);
			}
			const adapter = native();
			if (!adapter) return missing("eval");
			const label = labelOf(args);
			const token = evalToken();
			try {
				const start = await adapter.evaluate(
					label,
					evalScript(expression, args.awaitPromise === true, token),
				);
				const raw = await awaitStoredAnswer(
					(script) => adapter.evaluate(label, script),
					token,
					start,
				);
				return readEvalAnswer(raw);
			} catch (error) {
				return refused(error);
			}
		},
	};
}
