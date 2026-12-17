/**
 * The ConPTY close/reclaim state, split from the adapter so it can be tested against a fake shim.
 * `close` answers 1 for a joined reader, 2 for one that still owns `output`; anything but 1 leaves
 * the slot quarantined and the terminal not closed. There is no give-up count: the shim's reap is
 * non-blocking, so the adapter can retry on every tick until the reader really leaves.
 */

import { PTY_CLOSE_DEADLINE_MS, type PtyCleanup } from "@/plugins/pty-backend";
import type { WindowsPtyShim } from "./pty-ffi.ts";

/** A page close cannot wait forever on a reader that never leaves; the slot keeps retrying in the background. */
export function boundedClose(done: Promise<PtyCleanup>): Promise<PtyCleanup> {
	return Promise.race([
		done,
		new Promise<PtyCleanup>((resolve) => {
			const timer = setTimeout(() => resolve("incomplete"), PTY_CLOSE_DEADLINE_MS);
			timer.unref?.();
		}),
	]);
}

export interface CleanupControl {
	readonly state: PtyCleanup;
	close(): number;
	reap(): number;
}

export function cleanupControl(shim: WindowsPtyShim, index: number): CleanupControl {
	let state: PtyCleanup = "clean";
	return {
		get state() {
			return state;
		},
		close(): number {
			const result = Number(shim.shim_pty_close(index));
			if (result !== 1) state = "incomplete";
			return result;
		},
		reap(): number {
			if (state !== "incomplete") return 0;
			// 0 means the reader is still live, not a failure: the next tick tries again.
			const result = Number(shim.shim_pty_reap(index));
			if (result === 1) state = "clean";
			return result;
		},
	};
}
