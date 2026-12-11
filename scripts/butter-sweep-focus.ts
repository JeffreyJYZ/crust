/**
 * Capture-then-restore wrapper for the butter sweep child, in the shape `probe-run` uses for a
 * single command: capture the frontmost app before the probe starts, run the probe, then restore
 * that same app from a `finally` so a thrown test, a failed assertion and a timed-out run all
 * restore before the error propagates. The restore sits around the whole spawn, never inside a
 * per-row callback a failure would skip.
 *
 * No `probe-run` wrapping is required or assumed. The sweep test passes `restore: ACTIVATE`
 * itself, and activation is opt-in (exactly `CRUST_SWEEP_ACTIVATE=1`) because an activating
 * run raises two windows per sweep: without the flag the sweep runs without capture or restore.
 * The
 * default real IO is the harness focus pair from `scripts/harness/focus.ts`, the same mechanism
 * `probe-run` drives. A failed capture restores the named fallback app instead of doing nothing.
 * Fullscreen handling stays with the real restore, which skips activation for a fullscreen app.
 * A `finally` cannot survive the parent process being killed; that case stays out of scope here.
 */
import { captureFrontmost, restoreFocus } from "./harness/focus.ts";
import { FALLBACK_APP, type CapturedFocus } from "./harness/guard.ts";

/** The OS calls the wrapper needs, injectable so a test can drive it with a fake and never touch the screen. */
export interface SweepFocusIo {
	capture(): Promise<CapturedFocus | undefined>;
	restore(target: CapturedFocus): Promise<void>;
}

/** The real IO: the harness capture and restore pair. */
export const sweepFocusIo: SweepFocusIo = {
	capture: () => captureFrontmost(),
	restore: (target) => restoreFocus(target),
};

/**
 * Run `run` with focus restored afterwards. Capture happens before `run` is called, so before any
 * activation and before the first launch inside `run`. With `restore: false` nothing is captured
 * or restored, which is the non-activating default path. A capture that fails or throws resolves
 * to the named fallback target rather than skipping the restore.
 */
export async function runSweepWithFocus<Value>(
	run: () => Promise<Value>,
	options: { restore?: boolean; io?: SweepFocusIo; fallback?: string } = {},
): Promise<Value> {
	if (!(options.restore ?? true)) return run();
	const io = options.io ?? sweepFocusIo;
	let captured: CapturedFocus | undefined;
	try {
		captured = await io.capture();
	} catch {
		captured = undefined;
	}
	const target: CapturedFocus = captured ?? {
		name: options.fallback ?? FALLBACK_APP,
		fullscreen: false,
	};
	try {
		return await run();
	} finally {
		try {
			await io.restore(target);
		} catch {
			// Restore is a courtesy: it must never mask the run's own outcome or failure.
		}
	}
}
