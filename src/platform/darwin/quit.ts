/**
 * One quit, in the order the platform needs: stop the pump, settle what only a callback could settle,
 * close every window, tell the app delegate, then terminate.
 *
 * Split from `platform.ts` at the line cap, and along a real seam: the platform owns the pump and the
 * window store, and this module owns the sequence that must not be reordered. The pump stops first
 * because a completion queued behind it will never run, so the promises waiting on one are settled by
 * `settleForQuit` rather than left to die with the process.
 */
import { S } from "./objc.ts";
import { settleForQuit } from "./quit-teardown.ts";

export interface QuitSteps {
	/** `stopPump()`, so no further tick can dispatch a WebKit completion. */
	stop: () => void;
	/** Every tracked label, so each window's own destroy path still releases the preview panel. */
	labels: () => string[];
	destroy: (label: string) => void;
	/** The C block tables, drained only after the pump is stopped. */
	drains?: Parameters<typeof settleForQuit>[0];
	/** The lifecycle source's immediate quit; absent on a platform without the C unit. */
	immediate?: () => void;
	/** The NSApplication pointer, 0 when the platform never started AppKit. */
	app: number;
	leave: (code: number) => never;
}

export function runQuit(steps: QuitSteps): never {
	steps.stop();
	// Settle before the windows close, so a rejection names the quit rather than a vanished view.
	settleForQuit(steps.drains ?? {});
	for (const label of steps.labels()) steps.destroy(label);
	// `-terminate:` runs `applicationShouldTerminate:`, which defers with NSTerminateLater when a
	// before-quit watcher exists — right for a user's ⌘Q, wrong here: this path IS the decision, and
	// deferring spins a nested run loop for a reply nothing sends (a windowless process alive 40 s).
	if (steps.immediate !== undefined) {
		try {
			steps.immediate();
		} catch {
			// A platform without the C unit has nothing to tell.
		}
	}
	if (steps.app) {
		try {
			S.v1(steps.app, "terminate:", 0);
		} catch {
			// terminate: can close windows re-entrantly; the exit is still next.
		}
	}
	return steps.leave(0);
}
