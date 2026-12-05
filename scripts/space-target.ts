/**
 * Which Space a probe may move its window into, decided as a pure function so a fake display list
 * can prove the rule without touching SkyLight.
 *
 * The rule is per display and never machine-wide: this machine has two displays that show two
 * Spaces at once, and `SLSGetActiveSpace` answers for only one of them. A target is therefore
 * usable only when NO display's `Current Space` equals it, which is why the caller passes every
 * display it read rather than a single active id.
 */

/** One managed display: the Space it is showing, and every Space it carries. */
export interface Display {
	/** Its own `Current Space` id; 0 when that read failed. */
	current: number;
	spaces: number[];
}

export interface TargetInput {
	displays: Display[];
	/** How many windows SkyLight maps into this Space, through `SLSCopySpacesForWindows`. */
	windowsOn: (space: number) => number;
}

export interface Target {
	target: number;
	/** Empty means the Space holds no window, which is the preferred case. */
	windows: number;
	/** True when no Space free of windows existed and the least-populated one was taken. */
	fallback: boolean;
	displays: number;
	/** Every Space id a display is showing, so a row can be checked against the refusal. */
	visible: number[];
}

/** Every Space id any display is currently showing: the set a target must avoid. */
export function visibleSpaces(input: TargetInput | undefined): number[] {
	const visible = new Set<number>();
	for (const display of input?.displays ?? []) {
		if (display.current > 0) visible.add(display.current);
	}
	return [...visible];
}

/** Every distinct Space id across the display list, in the order the displays list them. */
export function knownSpaces(input: TargetInput | undefined): number[] {
	const ids: number[] = [];
	for (const display of input?.displays ?? []) {
		for (const space of display.spaces) {
			if (space > 0 && !ids.includes(space)) ids.push(space);
		}
	}
	return ids;
}

/**
 * The Space to move into, or a named refusal. Never returns a Space a display is showing, so a
 * window moved there cannot land on anybody's desktop by construction.
 */
export function pickTarget(input: TargetInput | undefined): Target | { refused: string } {
	if (input === undefined || input.displays.length === 0) {
		return { refused: "no managed display was readable, so no Space is known to be hidden" };
	}
	const visible = visibleSpaces(input);
	const candidates = knownSpaces(input).filter((id) => !visible.includes(id));
	if (candidates.length === 0) {
		return {
			refused: `every Space is shown by a display (${visible.join(", ")}); a move would be visible`,
		};
	}
	const counts = candidates.map((space) => input.windowsOn(space));
	const empty = candidates.filter((_, index) => counts[index] === 0);
	const chosen = empty[0] ?? candidates[0];
	if (chosen === undefined) return { refused: "the Space list was empty" };
	const windows = counts[candidates.indexOf(chosen)] ?? 0;
	return {
		target: chosen,
		windows,
		fallback: empty.length === 0,
		displays: input.displays.length,
		visible,
	};
}
