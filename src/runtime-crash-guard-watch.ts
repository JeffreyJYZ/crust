/**
 * The guard half: watch the armed process and record a crash. Split from the parent's spawn path so
 * neither side crosses the 200-line cap, and from the launch marker so a normal launch never
 * evaluates this file: `runCrashGuardIfMarked` imports it only for a marked process. A pid alone is
 * not an identity, so the token file must still hold this launch's id while the pid is alive.
 */

import type { GuardTarget } from "./runtime-crash-guard-mark.ts";
import { processStartTime } from "./runtime-crash-guard-start.ts";
import { guardTokenHeld } from "./runtime-crash-guard-token.ts";
import { readCrashRecord, recordCrash } from "./runtime-crash-store.ts";

export { processStartTime } from "./runtime-crash-guard-start.ts";

/** How often the guard asks whether the watched pid still exists. */
const POLL_MS = 100;

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		// EPERM means it exists and belongs to someone else; only ESRCH means gone.
		return (error as { code?: string }).code === "EPERM";
	}
}

/** Watch the armed process, then record the crash if the record says one happened. */
export async function watchCrashTarget(target: GuardTarget): Promise<void> {
	const identity = target.identity ?? processStartTime;
	for (;;) {
		// A lost token is a clean exit: the parent disarmed it on its way out.
		if (!guardTokenHeld(target.root, target.token)) return;
		if (!alive(target.pid)) break;
		// The pid is live, but it may be a different process now. The token survives a fault, so it
		// cannot distinguish reuse; the start time can. Stop without recording the old crash.
		// An unreadable start time is not reuse: the process can exit between `alive` and the read.
		// Only a *different* time proves a new process.
		if (target.since !== undefined) {
			const now = identity(target.pid);
			if (now !== undefined && now !== target.since) return;
		}
		// The identity probe may have outlived the process. Recheck liveness before sleeping, so a
		// fault whose child died during that probe is still recorded instead of left unwritten.
		if (!alive(target.pid)) break;
		await Bun.sleep(POLL_MS);
	}
	if (!guardTokenHeld(target.root, target.token)) return;
	// No record means a clean exit, and a clean exit is not a crash.
	const decoded = readCrashRecord(target.root);
	if (decoded) recordCrash(target.root, decoded);
}
