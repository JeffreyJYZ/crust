/**
 * The observe half of `crust:testing`: `query` reads the page as it is, `waitFor` polls until an
 * element exists, and `console` returns what the bridge's page-world tap recorded from document
 * start. None of the three changes anything, so they are safe to call on every step of a test.
 */

import { CrustError } from "../bridge/errors";
import { notImplemented } from "./define";
import { pause, requireSelector } from "./testing-args";
import type { Runner } from "./testing-run";
import type {
	ConsoleResult,
	QueryResult,
	TestingConsoleArgs,
	TestingSelectorArgs,
	TestingWaitArgs,
} from "./testing-types";

/** How often `waitFor` asks the page again. */
export const WAIT_INTERVAL_MS = 50;

/** How long `waitFor` waits when the caller names no `timeoutMs`. */
export const WAIT_DEFAULT_MS = 5000;

/**
 * How long `console` waits for the page's document-start tap. A window whose document has not
 * arrived has no tap yet, and `crust test` connects as soon as the bridge answers, which on a
 * bridge-served page can be before the navigation commits. A page that already has its document
 * without a tap is refused at once, so this bound is paid only while a load is in flight.
 */
export const CONSOLE_WAIT_MS = 5000;

/** The refusal a page without the tap gets: the limit is where the page came from, not a constant. */
function consoleRefusal() {
	return notImplemented(
		"testing.console needs the page-world console tap, which crust installs at document start " +
			"of a page it served itself, or injects into a `dev.url` page it started. A window whose " +
			"page comes from anywhere else records nothing.",
		"a page crust served or started, whose document has loaded",
	);
}

export function observeCommands(run: Runner) {
	return {
		/** The page as it is now: presence, visibility, geometry, text, value, attributes. */
		query: async (args: TestingSelectorArgs) =>
			run<QueryResult>("query", {
				selector: requireSelector(args),
				label: args?.label,
			}),
		/** Poll until the element exists; a timeout is `not-found`, never a silent success. */
		waitFor: async (args: TestingWaitArgs) => {
			const selector = requireSelector(args);
			const asked = args?.timeoutMs;
			if (
				asked !== undefined &&
				(typeof asked !== "number" || !Number.isFinite(asked) || asked < 0)
			) {
				throw new CrustError(
					"bad-request",
					'testing.waitFor "timeoutMs" must be a number >= 0',
				);
			}
			const timeout = asked ?? WAIT_DEFAULT_MS;
			// A poll's own cost counts. Counting WAIT_INTERVAL_MS per iteration reported the configured
			// budget rather than the wall time whenever a query blocked (a modal sheet, a slow page).
			const started = performance.now();
			const elapsed = (): number => Math.round(performance.now() - started);
			for (;;) {
				const probe = await run<QueryResult>("query", {
					selector,
					label: args?.label,
				});
				if ("exists" in probe) {
					if (probe.exists)
						return {
							ok: true as const,
							found: true as const,
							waitedMs: elapsed(),
						};
				} else if (probe.code !== "not-found") {
					// A window that is gone or a page that threw will not fix itself by waiting. Wrap it
					// as this wait's own failure instead of handing back the page's raw answer.
					const failure = {
						ok: false as const,
						code: probe.code,
						message: `testing.waitFor: ${selector} probe failed after ${elapsed()} ms: ${probe.message}`,
					};
					return "requires" in probe ? { ...failure, requires: probe.requires } : failure;
				}
				if (elapsed() >= timeout) {
					return {
						ok: false as const,
						code: "not-found" as const,
						message: `testing.waitFor: ${selector} did not appear within ${timeout} ms (waited ${elapsed()} ms)`,
					};
				}
				await pause(WAIT_INTERVAL_MS);
			}
		},
		/** The page's console entries, recorded by the bridge's page-world tap from document start. */
		console: async (args: TestingConsoleArgs) => {
			const since = args?.since;
			if (since !== undefined && (typeof since !== "number" || !Number.isFinite(since))) {
				throw new CrustError("bad-request", 'testing.console "since" must be a number');
			}
			const started = performance.now();
			for (;;) {
				const answer = await run<ConsoleResult>("console", {
					since: since ?? 0,
					label: args?.label,
				});
				// An adapter refusal names the evaluator it needs, so it is the whole answer.
				if (!("hooked" in answer)) return answer;
				if (answer.hooked) return answer;
				// A document that has arrived without a tap will never get one; only a load still in
				// flight is worth waiting on.
				if (answer.live !== false) return consoleRefusal();
				if (performance.now() - started >= CONSOLE_WAIT_MS) return consoleRefusal();
				await pause(WAIT_INTERVAL_MS);
			}
		},
	};
}
