/**
 * The POSIX pty's terminate shape: one `SIGTERM`, one bounded timer, then `SIGKILL` only if the
 * process group is still live. Split from `pty-posix.ts` so the sequence can be driven with an
 * injected child, signal function and liveness check, without a real shell or a real timer.
 *
 * `clean` needs two facts, not one: the group has no members and the direct child has actually
 * exited. A group can disappear from `kill(-pgid, 0)` while the child is still being reaped, so
 * answering on the group check alone reports `closed: true` for a pid that is still in the table.
 */

import { groupAlive, signalGroup, type GroupChild } from "./shell-group";
import { KILL_GRACE_MS } from "./sidecar-process";
import type { PtyCleanup } from "./pty-backend";

/** One group check inside the escalation; short enough that an exited group is noticed promptly. */
export const PTY_POLL_MS = 20;
/** Bounded wait for the group and the child to disappear after SIGKILL, before reporting incomplete. */
export const PTY_REAP_MS = 250;

/** Signal through the same group path `shell.kill` uses; `alive` is injectable for fakes. */
export function terminatePty(
	child: GroupChild,
	signal: (child: GroupChild, name: string) => void = signalGroup,
	alive: (child: GroupChild) => boolean = groupAlive,
	grace = KILL_GRACE_MS,
): Promise<PtyCleanup> {
	return new Promise((resolve) => {
		let exited = child.exitCode !== null || child.signalCode !== null;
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
		const check = (): void => {
			// Both halves: an ESRCH group alone is not proof the child has been reaped.
			if (!alive(child) && exited) finish("clean");
		};
		if (child.exited !== undefined) {
			void child.exited.then(
				() => {
					exited = true;
					check();
				},
				() => {
					exited = true;
					check();
				},
			);
		}
		if (!alive(child) && exited) {
			finish("clean");
			return;
		}
		try {
			signal(child, "SIGTERM");
		} catch {
			finish("incomplete");
			return;
		}
		poll = setInterval(check, PTY_POLL_MS);
		killer = setTimeout(() => {
			killer = undefined;
			if (!alive(child) && exited) {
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
			finish(!alive(child) && exited ? "clean" : "incomplete");
		}, grace + PTY_REAP_MS);
	});
}
