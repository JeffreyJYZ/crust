/**
 * The shell registry's record shape and its one growth bound. Kept apart from `shell.ts` so the plugin
 * stays under the 200-line cap; the shape also covers the `kill` escalation timer.
 */

import { type Child, finished, type LineRing, type Quiet } from "./shell-stream";

/** Finished records kept, so `output` still answers after exit. */
export const MAX_RECORDS = 256;

export interface Live {
	id: string;
	child: Child;
	stdout: LineRing;
	stderr: LineRing;
	/** Idle signal shared by both drains; `output` waits on it after the child exits. */
	quiet: Quiet;
	/** Set once `close` ended stdin, so a later `write` answers `no-stdin` instead of throwing. */
	stdinClosed: boolean;
	/** The `kill` escalation timer, cleared by the child's exit event. */
	killTimer?: ReturnType<typeof setTimeout>;
}

/** Past the cap, drop the oldest finished records; a live record is never pruned. */
export function prune(processes: Map<string, Live>): void {
	for (const [id, record] of processes) {
		if (processes.size <= MAX_RECORDS) return;
		if (finished(record.child)) processes.delete(id);
	}
}
