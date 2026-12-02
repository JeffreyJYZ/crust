/**
 * POSIX process-group ownership for spawned children. A child in its own group can be signalled with
 * `-pid`, so a descendant that inherited no tracked handle still dies on `shell.kill` and on quit.
 * Windows has no Job Object here, so that half stays unprovable and the ordinary child kill is kept.
 */

import { trackChild } from "../child-reap.ts";

export interface GroupChild {
	readonly pid: number;
	readonly exitCode: number | null;
	readonly signalCode: string | number | null;
	readonly exited?: Promise<number>;
	kill(signal?: string | number): unknown;
}

/** POSIX only: Windows needs a Job Object, so no group claim is made there. */
export const POSIX_GROUP = process.platform !== "win32";

const grouped = new WeakSet<object>();
const groups = new Set<GroupChild>();
let reaperInstalled = false;

/** Remember that this child was started detached, so a negative pid is ours to signal. */
export function markGrouped(child: GroupChild): void {
	if (POSIX_GROUP) grouped.add(child);
}

/** Whether the detached group still has members; false for a child with no group claim. */
export function groupAlive(child: GroupChild): boolean {
	if (!POSIX_GROUP || !grouped.has(child)) return false;
	try {
		process.kill(-child.pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** Signal the whole group, falling back to the direct child only when no group was created. */
export function signalGroup(child: GroupChild, signal: string | number): void {
	if (!POSIX_GROUP || !grouped.has(child)) {
		child.kill(signal);
		return;
	}
	try {
		process.kill(-child.pid, signal as NodeJS.Signals);
	} catch {
		try {
			child.kill(signal);
		} catch {
			// Nothing left to signal; the next reap pass sees it finished.
		}
	}
}

/**
 * Track the direct child in the shared reap set as before, and keep its group in a private set for
 * the exit pass. The private set does not affect `liveChildren()`; a group whose leader exited is
 * still signalled at quit, while the shared set stays accurate for every other caller.
 */
export function trackGroupedChild(child: GroupChild): void {
	if (!POSIX_GROUP || !grouped.has(child)) {
		trackChild(child);
		return;
	}
	trackChild(child);
	groups.add(child);
	if (!reaperInstalled) {
		reaperInstalled = true;
		process.on("exit", () => {
			for (const group of groups) {
				if (!groupAlive(group)) continue;
				try {
					process.kill(-group.pid, "SIGKILL");
				} catch {
					// Already gone.
				}
			}
		});
	}
	const poll = (): void => {
		if (!groupAlive(child)) {
			groups.delete(child);
			return;
		}
		setTimeout(poll, 200);
	};
	if (child.exited !== undefined) void child.exited.then(poll, poll);
	else poll();
}
