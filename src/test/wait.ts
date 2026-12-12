/**
 * `waitForText`: the one deliberate addition over the shipped verbs.
 * Existence alone proves nothing for async page work, so this polls
 * `query` through an injected sleep until the element's text contains the
 * string, and on timeout names the selector, the waited time and the last
 * text actually read. No new bridge command.
 */

import type { QueryResult } from "../plugins/testing-types.ts";
import type { TestSleep } from "./transport.ts";

export interface WaitForTextOptions {
	timeoutMs?: number;
	pollMs?: number;
	sleep?: TestSleep;
	/** Target window. Default: this page's label. */
	label?: string;
}

export type QueryText = (selector: string, opts?: { label?: string }) => Promise<QueryResult>;

/** Build a `waitForText` over one page's `query` and its default sleep. */
export function createWaitForText(query: QueryText, defaultSleep: TestSleep) {
	return async function waitForText(
		selector: string,
		text: string,
		opts: WaitForTextOptions = {},
	): Promise<QueryResult> {
		const timeoutMs = opts.timeoutMs ?? 5000;
		const pollMs = opts.pollMs ?? 50;
		const sleep = opts.sleep ?? defaultSleep;
		let lastText = "";
		let lastError: string | undefined;
		let waitedMs = 0;
		for (;;) {
			try {
				const result = await query(selector, { label: opts.label });
				lastText = result.text;
				lastError = undefined;
				if (result.exists && result.text.includes(text)) return result;
			} catch (error) {
				lastError = error instanceof Error ? error.message : String(error);
			}
			if (waitedMs >= timeoutMs) {
				throw new Error(
					`crust: ${selector} never showed ${JSON.stringify(text)} within ${timeoutMs} ms ` +
						`(last text ${JSON.stringify(lastText)}` +
						`${lastError === undefined ? "" : `, last error: ${lastError}`})`,
				);
			}
			await sleep(pollMs);
			waitedMs += pollMs;
		}
	};
}
