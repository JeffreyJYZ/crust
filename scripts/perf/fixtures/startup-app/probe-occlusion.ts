/**
 * Probe-only occlusion disable for the startup app arm, reached from the fixture
 * entry after `app.run()` has created the window. The fixture never activates,
 * so while another app is frontmost WebKit considers the window occluded and
 * suspends requestAnimationFrame: the page loads, nothing paints, and no
 * first-frame report ever arrives. Disabling WebKit's occlusion detection on
 * the webview (occlusion only, no composited-bit prime) lets the window paint
 * in place without taking focus and without the hold's second private send.
 *
 * The gate is launcher environment, never app config: both
 * `CRUST_STARTUP_PROBE_OCCLUSION=1` and `CRUST_TEST=1` must be present, and only
 * the perf probe launchers set them (`startup-app.ts` in-process,
 * `startup-budget-arms.ts` and `startup-shipped.ts` when they spawn the shipped
 * binary). No `crust.config.ts` key turns this on (the testing validator rejects
 * unknown keys), the build writes neither variable into the bundle, and a normal
 * user launch carries neither, so a shipped app never sends the private selector.
 * Release goes through the shared occlusion owner, so a capture racing this probe
 * only raises and lowers the same ref count. The off-active-Space wake and its
 * first-frame waits live in `probe-space.ts`, under this same gate.
 */
import {
	occlusionOwner,
	type OcclusionSender,
} from "../../../../src/platform/darwin/occlusion.ts";
import { cls, S } from "../../../../src/platform/darwin/objc.ts";

const PROBE_FLAG = "CRUST_STARTUP_PROBE_OCCLUSION";
const TEST_FLAG = "CRUST_TEST";
const OCCLUSION_SELECTOR = "_setWindowOcclusionDetectionEnabled:";
const probeHolder = Symbol("startup probe occlusion");

/** Both launcher flags, each exactly "1": an app config cannot carry either. */
export function probeOcclusionEnabled(
	env: Record<string, string | undefined> = process.env,
): boolean {
	return env[PROBE_FLAG] === "1" && env[TEST_FLAG] === "1";
}

const send: OcclusionSender = (view, enabled) => {
	try {
		S.vb1(view, OCCLUSION_SELECTOR, enabled ? 1 : 0);
		return true;
	} catch {
		return false;
	}
};

/** The root view and its descendants, bounded: the webview is one of them. */
function viewsIn(root: number, into: number[], depth: number): void {
	if (root === 0 || into.length >= 64) return;
	into.push(root);
	if (depth <= 0) return;
	let subs = 0;
	try {
		subs = S.p0Or0(root, "subviews");
	} catch {
		return;
	}
	if (subs === 0) return;
	const count = S.q0(subs, "count");
	for (let i = 0; i < count; i++) viewsIn(S.p1(subs, "objectAtIndex:", i), into, depth - 1);
}

/** Every `NSWindow *` the app currently holds. */
export function appWindows(): number[] {
	const app = S.p0(cls("NSApplication"), "sharedApplication", true);
	const windows = S.p0(app, "windows");
	const found: number[] = [];
	const count = S.q0(windows, "count");
	for (let i = 0; i < count; i++) found.push(S.p1(windows, "objectAtIndex:", i));
	return found;
}

/** Every view of every app window: the private selector answers only on a WKWebView. */
function candidateViews(): number[] {
	const found: number[] = [];
	for (const win of appWindows()) viewsIn(S.p0Or0(win, "contentView"), found, 6);
	return found;
}

/**
 * Disable occlusion detection on the probe window's webview and return the views
 * held, for `restoreProbeOcclusion`. Throws by name when the gate is on but no
 * view accepted the selector, so the arm refuses instead of timing out silently.
 * With the gate off this sends nothing and returns nothing.
 */
export function disableProbeOcclusion(
	env: Record<string, string | undefined> = process.env,
): number[] {
	if (!probeOcclusionEnabled(env)) return [];
	const held: number[] = [];
	for (const view of candidateViews()) {
		if (occlusionOwner.acquire(view, probeHolder, send)) held.push(view);
	}
	if (held.length === 0) {
		throw new Error(
			"startup probe: occlusion disable refused: no webview accepted " +
				`${OCCLUSION_SELECTOR} (zero frames would follow)`,
		);
	}
	return held;
}

/** Hand WebKit's default back through the shared owner; releasing twice is a no-op there. */
export function restoreProbeOcclusion(views: readonly number[]): void {
	for (const view of views) occlusionOwner.release(view, probeHolder);
}
