/**
 * `shell.kill`'s grace-then-`SIGKILL` shape. It mirrors `sidecar-commands.ts`'s `kill` and reuses that
 * path's `KILL_GRACE_MS`: one `SIGTERM`, one timer, cleared by the child's exit event, with a forced
 * kill only if the child is still live when the timer fires. Kept apart from `shell.ts` so the plugin
 * stays under the 200-line cap.
 */

import { KILL_GRACE_MS } from "./sidecar-process";
import { groupAlive, signalGroup } from "./shell-group";
import { finished, type Child } from "./shell-stream";

/** The part of a shell record the escalation needs. */
export interface Killable {
	id: string;
	child: Child;
	killTimer?: ReturnType<typeof setTimeout>;
}

/** The exit event ends the escalation; no timer may outlive the child it was armed for. */
export function clearKillTimer(record: Killable): void {
	if (record.killTimer === undefined) return;
	clearTimeout(record.killTimer);
	record.killTimer = undefined;
}

/**
 * Signal a child and arm the escalation. The registry check makes a timer harmless if the record was
 * pruned or replaced in the meantime. A record that outlives its process is intentional here: `output`
 * still answers after exit, so this never deletes a finished record.
 */
export function terminate(
	registry: Map<string, Killable>,
	record: Killable,
	grace = KILL_GRACE_MS,
): void {
	if (finished(record.child) && !groupAlive(record.child)) return;
	signalGroup(record.child, "SIGTERM");
	clearKillTimer(record);
	record.killTimer = setTimeout(() => {
		if (registry.get(record.id) !== record) return;
		// The direct child may have accepted SIGTERM while a descendant still holds the group;
		// that descendant is why the escalation exists, so keep going until the group is gone.
		if (finished(record.child) && !groupAlive(record.child)) return;
		record.killTimer = undefined;
		try {
			signalGroup(record.child, "SIGKILL");
		} catch {
			// Nothing left can end it; do not keep reporting it as live.
			registry.delete(record.id);
		}
	}, grace);
}
