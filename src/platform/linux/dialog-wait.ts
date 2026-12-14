/**
 * The wait for a Linux panel's answer, split from `dialog.ts` at the line cap and along the seam
 * that matters: the adapter owns the commands and the slot, this owns the poll that turns GTK's
 * `"response"` signal into an answer.
 *
 * **The wait is bounded.** It used to have no deadline, so a pump that stopped before the response
 * arrived (an app quitting, a run loop that ended) left the loop spinning forever with the panel
 * unreleased and the promise unsettled. The bound names itself and releases the panel, so the caller
 * learns which command timed out instead of hanging.
 */
import { readDialogPaths } from "./dialog-answer.ts";
import { DIALOG_POLL_INTERVAL_MS, LINUX_DIALOG_STATUS } from "./dialog-status.ts";
import type { LinuxShim } from "./shim-ffi.ts";

/** What the page can do to the wait: mark it abandoned, so a replacement pick cannot answer it. */
export interface DialogWait {
	abandon(): void;
}

export interface DialogWaitOptions {
	/** The shim the wait polls. */
	native: LinuxShim;
	/** The bound, already clamped by the adapter. */
	timeoutMs: number;
	/** The page's cancel reaching this wait, installed by the adapter before the wait starts. */
	pending: { current: DialogWait | null };
}

/**
 * Poll the status until the panel answers, the page abandons it, or the bound expires. Every exit
 * releases the panel exactly once, and the accepted path reads the paths before that release so a
 * malformed or truncated answer still names itself.
 */
export async function awaitDialogAnswer(
	command: string,
	options: DialogWaitOptions,
): Promise<{ paths: string[] }> {
	const { native, timeoutMs, pending } = options;
	const request = { abandoned: false };
	const abandon = (): void => {
		request.abandoned = true;
	};
	const handle: DialogWait = { abandon };
	pending.current = handle;
	const deadline = Date.now() + timeoutMs;
	try {
		for (;;) {
			if (request.abandoned) return { paths: [] };
			const status = Number(native.shim_dialog_status?.() ?? 0);
			if (status === LINUX_DIALOG_STATUS.accepted) {
				let paths: string[];
				try {
					paths = readDialogPaths(native, command);
				} finally {
					// A malformed or truncated answer is still a panel that must be released.
					native.shim_dialog_release?.();
				}
				return { paths };
			}
			if (status === LINUX_DIALOG_STATUS.cancelled) {
				native.shim_dialog_release?.();
				return { paths: [] };
			}
			if (status !== LINUX_DIALOG_STATUS.pending) {
				throw new Error(`crust: ${command} lost its panel (status ${status})`);
			}
			if (Date.now() >= deadline) {
				// Release first, then refuse: a panel left up would keep the pump's response
				// signal pointed at a request nobody is awaiting.
				native.shim_dialog_release?.();
				throw new Error(
					`crust: ${command} did not answer within ${timeoutMs} ms, so the panel ` +
						`was released without a result`,
				);
			}
			await new Promise<void>((resolve) => setTimeout(resolve, DIALOG_POLL_INTERVAL_MS));
		}
	} finally {
		if (pending.current === handle) pending.current = null;
	}
}
