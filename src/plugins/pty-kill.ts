/**
 * The POSIX pty's terminate shape: one `SIGTERM`, one bounded timer, then `SIGKILL` only if the
 * process group is still live. Split from `pty-posix.ts` so the sequence can be driven with an
 * injected child, signal function and liveness check, without a real shell or a real timer.
 *
 * Liveness is the group's, never the direct child's: a shell that exited can leave a descendant
 * holding the group, and that descendant is what the escalation exists to end.
 */

import { groupAlive, signalGroup, type GroupChild } from "./shell-group";
import { KILL_GRACE_MS } from "./sidecar-process";
import type { PtyCleanup } from "./pty-backend";

/** One group check inside the escalation; short enough that an exited group is noticed promptly. */
export const PTY_POLL_MS = 20;
/** Bounded wait for the group to disappear after SIGKILL, before reporting incomplete. */
export const PTY_REAP_MS = 250;

/** Signal through the same group path `shell.kill` uses; `alive` is injectable for fakes. */
export function terminatePty(
	child: GroupChild,
	signal: (child: GroupChild, name: string) => void = signalGroup,
	alive: (child: GroupChild) => boolean = groupAlive,
	grace = KILL_GRACE_MS,
): Promise<PtyCleanup> {
	// A group with no members has nothing to terminate, whatever the direct child's status says.
	if (!alive(child)) return Promise.resolve("clean");
	return new Promise((resolve) => {
		let poll: ReturnType<typeof setInterval> | undefined;
		let killer: ReturnType<typeof setTimeout> | undefined;
		let deadline: ReturnType<typeof setTimeout> | undefined;
		let done = false;
		const finish = (result: PtyCleanup): void => {
			if (done) return;
			done = true;
			if (poll !== undefined) clearInterval(poll);
			if (killer !== undefined) clearTimeout(killer);
			if (deadline !== undefined) clearTimeout(deadline);
			resolve(result);
		};
		try {
			signal(child, "SIGTERM");
		} catch {
			resolve("incomplete");
			return;
		}
		poll = setInterval(() => {
			if (!alive(child)) finish("clean");
		}, PTY_POLL_MS);
		killer = setTimeout(() => {
			killer = undefined;
			if (!alive(child)) {
				finish("clean");
				return;
			}
			try {
				signal(child, "SIGKILL");
			} catch {
				finish("incomplete");
			}
		}, grace);
		deadline = setTimeout(() => {
			deadline = undefined;
			finish(alive(child) ? "incomplete" : "clean");
		}, grace + PTY_REAP_MS);
	});
}
