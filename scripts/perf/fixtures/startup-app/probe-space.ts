/**
 * The probe's off-active-Space half: a window created off every display's current
 * Space is the second suspension, and occlusion off alone does not wake it
 * (measured 2026-12-09: the window keeps the creation Space through re-sends of
 * `moveToActiveSpace` ordering, and the page stays suspended for 16 s). Ordering
 * such a window out and back in after the occlusion disable re-evaluates WebKit
 * visibility without placing it on a shown Space: the report arrives offscreen,
 * the app never activates. That invisibility is enforced here, not inferred
 * from the desktop state: after the wake, the on-screen window listing must
 * prove every woken window unlisted, or the run refuses by that name and stops.
 * When no report arrives within the short grace, the arms refuse by the Space
 * name instead of waiting out the full first-frame deadline, because a run in
 * that state is unmeasurable, not slow.
 *
 * Same launcher-environment gate as `probe-occlusion.ts`, imported from there:
 * no config key turns any of this on, and a normal launch sends nothing.
 */
import { S } from "../../../../src/platform/darwin/objc.ts";
import { slsNative } from "../../../../src/cli/perf/sls-native.ts";
import { appWindows, probeOcclusionEnabled } from "./probe-occlusion.ts";

/** The full first-frame wait on a Space the window can paint on: a suspended page is the only miss. */
export const FIRST_FRAME_DEADLINE_MS = 20_000;

/**
 * The wait after the off-active-Space wake: the measured report lands within one
 * 250 ms poll of the re-order, so 3 s is an order of magnitude of headroom, and a
 * page that has not painted by then was never going to paint in that state.
 */
export const OFF_ACTIVE_SPACE_GRACE_MS = 3_000;

/** The first-frame wait for this desktop state. */
export function firstFrameWaitMs(offActiveSpace: boolean): number {
	return offActiveSpace ? OFF_ACTIVE_SPACE_GRACE_MS : FIRST_FRAME_DEADLINE_MS;
}

/** The refusal when the wait expires, naming the Space state that caused it. */
export function offActiveSpaceRefusal(): string {
	return (
		"startup probe: window not on active space after creation (isOnActiveSpace=0): " +
		"the page cannot paint in this desktop state, so this run is unmeasurable, not slow"
	);
}

/** The timeout text for a first-frame wait. */
export function firstFrameTimeoutMessage(offActiveSpace: boolean): string {
	return offActiveSpace
		? offActiveSpaceRefusal()
		: `no first-frame report within ${FIRST_FRAME_DEADLINE_MS} ms: zero frames drawn, the page loaded but rAF never ran`;
}

/** `-isOnActiveSpace` as 1, 0, or -1 when the read itself failed. */
function readOnActiveSpace(win: number): number {
	try {
		return S.b0(win, "isOnActiveSpace") ? 1 : 0;
	} catch {
		return -1;
	}
}

/** Where the probe windows sit relative to a shown Space: `off`, `on`, or not yet readable. */
export type ProbeWindowSpace = "off" | "on" | "unknown";

/**
 * The probe windows' Space state. `unknown` covers the gate off, no window yet
 * (a driver that resumes before the entry creates its window reads exactly
 * that, measured 2026-12-09), and every read failing. Any window proven on a
 * shown Space answers `on`; otherwise readable windows answer `off`.
 */
export function probeWindowSpace(
	env: Record<string, string | undefined> = process.env,
): ProbeWindowSpace {
	if (!probeOcclusionEnabled(env)) return "unknown";
	const reads = appWindows().map(readOnActiveSpace);
	if (reads.length === 0 || reads.every((read) => read === -1)) return "unknown";
	return reads.some((read) => read === 1) ? "on" : "off";
}

/** Whether the probe gate is on and no app window sits on a shown Space. */
export function probeWindowsOffActiveSpace(
	env: Record<string, string | undefined> = process.env,
): boolean {
	return probeWindowSpace(env) === "off";
}

/**
 * The guard refusal for one on-screen listing read: listed or unreadable refuses,
 * unlisted passes. Distinct from the cannot-paint refusal above, so a reader can
 * tell "no report will come" from "the wake appeared over the owner's work".
 */
export function onScreenGuardRefusal(read: number): string | undefined {
	if (read === 0) return undefined;
	return read > 0
		? "startup probe: probe window on-screen guard refused: " +
				"CGWindowListCopyWindowInfo optionOnScreenOnly lists the woken window, " +
				"so the wake put a window over the owner's work"
		: "startup probe: probe window on-screen guard refused: " +
				"the on-screen listing could not be read, so the wake cannot be proven invisible";
}

/**
 * Prove the wake left every woken window off every display, or throw by name.
 * One listing read per woken window, on the wake path only; the SkyLight unit
 * compiles on first guard call, never on a run whose window needed no wake.
 */
function refuseIfWokenOnScreen(woken: readonly number[]): void {
	if (woken.length === 0) return;
	const sls = slsNative();
	for (const win of woken) {
		const refusal = onScreenGuardRefusal(Number(sls.sls_cg_listed_on_screen(win) ?? -1));
		if (refusal !== undefined) throw new Error(refusal);
	}
}

/**
 * Order every off-active-Space window out and back in, without activation and
 * without moving it to a shown Space, then prove none of them is on screen.
 * Answers whether any window was sent, so the caller can bound its first-frame
 * wait by the short grace and mark the run.
 */
export function wakeOffActiveSpaceWindows(
	env: Record<string, string | undefined> = process.env,
): boolean {
	if (!probeOcclusionEnabled(env)) return false;
	const woken: number[] = [];
	for (const win of appWindows()) {
		if (readOnActiveSpace(win) !== 0) continue;
		try {
			S.v0(win, "orderOut:");
			S.v0(win, "orderFrontRegardless");
			woken.push(win);
		} catch {
			// A window that closed mid-probe needs no wake.
		}
	}
	refuseIfWokenOnScreen(woken);
	return woken.length > 0;
}
