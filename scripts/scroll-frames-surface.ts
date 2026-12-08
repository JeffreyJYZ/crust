/**
 * The AppKit half of the scroll probe: one offscreen window with a webview inside it, and the
 * occlusion hold that makes `-evaluateJavaScript:` complete on a window nobody can see.
 *
 * The window is created at negative coordinates and `orderFrontRegardless` is never called. That is
 * the whole point: a probe window at 60,60 with `setIgnoresMouseEvents:` still puts itself over the
 * owner's work and takes his focus, measured twice on 2026-12-08. Visibility is not what makes an
 * evaluation complete, the hold is, so a probe never needs to show itself.
 *
 * The hold is the same pair `probe-eval-visibility.ts` measured: the private occlusion-detection
 * disable on the webview, plus `prime`, the private `_setOcclusionStateIsVisible:` that flips
 * `occlusionState` from 8192 to 8194 for a window no public API can raise.
 *
 * `-orderBack:` offscreen is what starts the page's frame clock, measured 2026-12-08 on this machine.
 * With the hold alone and no ordering at all, the page answers `visibilityState: hidden` and its
 * animation frames never run (`requestAnimationFrame` fired once in 1.5 s while `setInterval` kept
 * ticking), so a scroll measurement there reports a stalled page, not a jerky one. `-orderBack:`
 * places the window BELOW everything on the current Space without activating the app and without
 * taking key: `isVisible` 1, `occlusionState` 8194, `visibilityState` visible, and 86 frames in
 * 1.5 s. It is never `orderFrontRegardless`, which is what put the owner's focus over his work.
 */
import { darwinSnapshotShim } from "@/platform/darwin/snapshot.ts";
import { shim } from "@/platform/darwin/index.ts";
import { cstr, S } from "@/platform/darwin/objc.ts";
import { perfNative } from "@/cli/perf/perf-native.ts";

export interface ProbeSurface {
	web: number;
	win: number;
	/** The webview's occlusion detection was disabled by the private selector. */
	occlusionHeld: boolean;
	/** The composited bit was forced on the window by the private selector. */
	primed: boolean;
	/** Undo both private sends and take the window down. Safe on a window that never loaded. */
	teardown(): void;
}

/**
 * Build the surface. `width` and `height` are the content size; the window stays off every display.
 * Every send is guarded by `S`, so a selector missing on this macOS refuses by name rather than
 * smashing a receiver.
 */
export function createProbeSurface(width: number, height: number): ProbeSurface {
	const native = perfNative();
	const snapshot = darwinSnapshotShim();
	const configuration = Number(shim().symbols.shim_webview_configuration() ?? 0);
	const web = Number(shim().symbols.shim_webview_new(configuration, width, height) ?? 0);
	const win = Number(shim().symbols.shim_window_new(-4000, -4000, width, height, 0n, 2n, 0) ?? 0);
	S.v1(win, "setContentView:", web);
	S.vb1(win, "setIgnoresMouseEvents:", 1);
	S.vb1(win, "setReleasedWhenClosed:", 0);
	const occlusionHeld = Number(native.perf_occlusion(web, 0) ?? 0) === 1;
	const primed =
		web !== 0 &&
		snapshot.primeAvailable !== undefined &&
		snapshot.prime !== undefined &&
		snapshot.primeAvailable(web) &&
		snapshot.prime(web, true);
	// `-orderBack:` puts it below every window on the current Space so the frame clock runs. `-orderOut:`
	// (which the teardown sends) is the state with no frames at all.
	S.v1(win, "orderBack:", 0);

	return {
		web,
		win,
		occlusionHeld,
		primed,
		teardown() {
			if (primed) snapshot.prime?.(web, false);
			if (win) {
				// `-orderOut:` takes the sender, `-close` takes none; AppKit answers `orderOut` with no
				// colon as an unknown selector, which the guard refuses by name.
				S.v1(win, "orderOut:", 0);
				S.v0(win, "close");
			}
		},
	};
}

/** Load a URL into the probe's webview; 1 means WebKit accepted the navigation. */
export function loadInto(web: number, url: string): number {
	return Number(shim().symbols.shim_webview_load(web, cstr(url)) ?? 0);
}
