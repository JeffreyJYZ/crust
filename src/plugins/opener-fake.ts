/**
 * The fake and status codes `crust:opener`'s suites share: every test injects a fake adapter, so nothing
 * opens a file, a URL or a Finder window — a test that launched a browser on a machine someone is using
 * would be a defect, not a proof. `OPENER_STATUS` is restated because the plugin owns no framework.
 */

import type { OpenerAdapter, OpenerOutcome } from "@/plugins/opener.ts";

export const OPENED = 0;
export const NOT_FOUND = 1;
export const REFUSED = 2;

export interface Recorded {
	adapter: OpenerAdapter;
	seen: string[];
}

/** A fake that answers `answer` to every command and records what it was handed. */
export function fake(answer: OpenerOutcome = { status: OPENED, reason: "opened" }): Recorded {
	const seen: string[] = [];
	const record = (text: string): OpenerOutcome => {
		seen.push(text);
		return answer;
	};
	return {
		seen,
		adapter: {
			openPath: (path) => record(path),
			openUrl: (url) => record(url),
			revealItem: (path) => record(path),
		},
	};
}
