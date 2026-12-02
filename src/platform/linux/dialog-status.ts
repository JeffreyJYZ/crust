/**
 * The numeric contracts of the Linux dialog shim, kept apart so `dialog.ts` stays under the line cap.
 * `dialog.ts` re-exports the three names it has always exported; importing them here changes no API.
 */

/** `shim_dialog_status`: 0 idle, 1 pending, 2 accepted, 3 cancelled. */
export const LINUX_DIALOG_STATUS = {
	idle: 0,
	pending: 1,
	accepted: 2,
	cancelled: 3,
} as const;

/** How often the wait re-reads the status; the signal itself lands in a pump slice. */
export const DIALOG_POLL_INTERVAL_MS = 50;

/**
 * What `shim_dialog_open`/`shim_dialog_save` answer: 1 started, -2 an entry point is absent,
 * -3 GTK refused to build it, -4 a panel is already up.
 */
export const LINUX_DIALOG_START = {
	started: 1,
	missing: -2,
	refused: -3,
	busy: -4,
} as const;

/** A negative `shim_dialog_count` means a selected path was cut to the shim's buffer. */
export const LINUX_DIALOG_TRUNCATED = -1;
