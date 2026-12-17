/**
 * `Bun.Terminal` as the POSIX pty: no libc bound, no `openpty` (measured on Bun 1.4.5).
 *
 * `Bun.spawn` attaches the terminal, so the child's stdin/stdout/stderr are the pty and `stty size`
 * answers the size the page asked for. The terminal's own `exit` callback is the pty lifecycle (0
 * EOF, 1 error), never the child's status, so `exited` stays the subprocess's own promise.
 *
 * A child that traps SIGHUP and SIGTERM must still die on `close`: it is detached into its own
 * process group so the whole descendant tree can be signalled, with a bounded SIGKILL escalation.
 */

import type { PtyBackend, PtyCleanup, PtyOpenRequest, PtyTerminal } from "./pty-backend";
import { terminatePty } from "./pty-kill";
import { groupAlive, markGrouped, signalGroup } from "./shell-group";

/**
 * One close promise per attempt: a clean close is memoised, but an incomplete or rejected close is
 * discarded so a later page `close` really retries the group reclaim instead of replaying a stale
 * failure. Concurrent calls inside one attempt share the same promise.
 */
export function retryableClose(once: () => Promise<PtyCleanup>): () => Promise<PtyCleanup> {
	let pending: Promise<PtyCleanup> | undefined;
	return () => {
		if (pending === undefined) {
			pending = once().then(
				(result) => {
					if (result !== "clean") pending = undefined;
					return result;
				},
				(error) => {
					pending = undefined;
					throw error;
				},
			);
		}
		return pending;
	};
}

function terminal(request: PtyOpenRequest): PtyTerminal {
	const term = new Bun.Terminal({
		cols: request.cols,
		rows: request.rows,
		name: "xterm-256color",
		data: (_term, bytes) => void request.onData(bytes),
	});
	let child: Bun.Subprocess;
	try {
		child = Bun.spawn({
			cmd: [request.shell],
			cwd: request.cwd,
			env: request.env,
			terminal: term,
			// A group of its own, so `signalGroup(-pid)` reaches a descendant that trapped the hangup.
			detached: process.platform !== "win32",
		});
		markGrouped(child);
	} catch (error) {
		term.close();
		throw error;
	}
	let closed = false;
	let cleanup: PtyCleanup = "clean";
	const closeOnce = async (): Promise<PtyCleanup> => {
		// Closing the master hangs the pty up, which ends a cooperating shell; the escalation
		// handles one that traps the hangup and the first signal.
		try {
			term.close();
		} catch {
			// Already closed under us; the group's own exit is what still matters.
		}
		closed = true;
		// A child that already exited can still leave descendants in its group. A retry whose group
		// has since gone is a clean close, whatever the earlier attempt reported.
		if (!groupAlive(child)) {
			cleanup = "clean";
			return cleanup;
		}
		try {
			cleanup = await terminatePty(child, signalGroup, groupAlive);
		} catch {
			// No signal path was armed, so the group may still be live: never report clean.
			cleanup = "incomplete";
		}
		return cleanup;
	};
	return {
		pid: child.pid,
		get closed() {
			return closed || term.closed;
		},
		get cleanup() {
			return cleanup;
		},
		get exitCode() {
			return child.exitCode;
		},
		get signalCode() {
			return child.signalCode;
		},
		exited: child.exited,
		write: (data) => term.write(data),
		resize: (cols, rows) => term.resize(cols, rows),
		close: retryableClose(closeOnce),
		kill: (signal) => {
			// The direct child's status says nothing about descendants still in its group.
			signalGroup(child, signal ?? "SIGTERM");
		},
	};
}

/** The pty every platform but Windows has, through Bun's own terminal. */
export function posixPtyBackend(): PtyBackend {
	return { open: terminal };
}
