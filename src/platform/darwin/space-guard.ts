/**
 * The hard guard a probe passes before it measures anything, as a pure function so a fake listing
 * proves it without a window.
 *
 * Both refusals exist because the earlier version of this probe measured a window that a second
 * display was showing: it compared against one machine-wide Space id, so the Space it picked was
 * the other display's current one, and the owner watched the window being measured. A window that
 * `CGWindowListCopyWindowInfo` reports under optionOnScreenOnly must never be measured at all.
 */

export interface GuardAnswer {
	ok: boolean;
	refused?: string;
}

/**
 * `onScreen` is the optionOnScreenOnly listing: 1 when a display is showing the window, 0 when no
 * display is, and -1 when the listing could not be read. Only 0 may be measured, because an
 * unreadable answer cannot be told apart from a visible window.
 */
export function guardOnScreen(onScreen: number): GuardAnswer {
	if (onScreen === 0) return { ok: true };
	if (onScreen > 0) {
		return {
			ok: false,
			refused:
				"CGWindowListCopyWindowInfo optionOnScreenOnly lists the probe window, so a display " +
				"is showing it: refusing to measure a window the owner can see",
		};
	}
	return {
		ok: false,
		refused: "the on-screen window listing could not be read, so it proves nothing",
	};
}

/**
 * `inUse` is `sls_space_in_use` for the chosen target: 1 when any display shows that Space, 0 when
 * none does, -1 when the display list was unreadable. The move is only trustworthy at 0.
 */
export function guardHidden(inUse: number, target: number): GuardAnswer {
	if (inUse === 0) return { ok: true };
	if (inUse > 0) {
		return {
			ok: false,
			refused: `Space ${target} is the current Space of some display, so a window moved there is visible`,
		};
	}
	return {
		ok: false,
		refused: `Space ${target}'s display reads could not be read, so it is not proven hidden`,
	};
}
