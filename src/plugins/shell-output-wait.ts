/**
 * The two waits one `shell.output` call can enter, each with a bound. Kept apart from `shell.ts` so
 * the command registry stays under the 200-line cap, and because "what the caller holds when a
 * deadline fires" is a decision worth one home.
 *
 * Neither wait cancels anything: the process keeps running, its drains keep filling its ring, and
 * `list()` still names it. Only the *call* ends, so a caller can poll or kill rather than being
 * stuck. That is the difference from the drain's own quiet/ceiling signals, which do cancel a reader.
 */

import type { Quiet } from "./shell-quiet";
import { type Child, finished } from "./shell-stream";

/** How long one `output` call may wait when the caller names no bound of its own. */
export const OUTPUT_CALL_MS = 5000;

/** The caller's own bound when it is a usable number, else the plugin's. */
export function timeoutMs(args: { timeoutMs?: unknown }, fallback: number): number {
	const asked = args.timeoutMs;
	if (typeof asked !== "number" || !Number.isFinite(asked) || asked <= 0) return fallback;
	return asked;
}

/** Wait for the record's drain to settle; `true` when the bound fired first. */
export async function settles(record: { quiet: Quiet }, bound: number): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<true>((resolve) => {
		timer = setTimeout(() => resolve(true), bound);
	});
	try {
		return await Promise.race([record.quiet.wait().then(() => false as const), expired]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

/** Wait for a live child to exit; `true` when the bound fired first and it is still running. */
export async function exits(child: Child, bound: number): Promise<boolean> {
	if (finished(child)) return false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expired = new Promise<true>((resolve) => {
		timer = setTimeout(() => resolve(true), bound);
	});
	try {
		return await Promise.race([child.exited.then(() => false as const), expired]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}
