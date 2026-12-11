/**
 * The every-window-closed poll: one timer that reads the live window set and reports what changed.
 *
 * Split from `app-watch.ts` when the revocation hook pushed that file past the line cap.
 *
 * `onGone` is the reason this exists as a separate concern. A window can die without running
 * `window.close`, the title-bar button, a quit, a webview crash, and only a poll over the live set
 * sees every route. So the revocation of a closed window's document token hangs here, on the one
 * signal every close path produces (8.5.1).
 */
import type { CrustConfig, WindowConfig } from "./config/index.ts";
import type { Platform } from "./app-types.ts";
import { isWindowOpen } from "./app-windows.ts";

/** The default poll interval for "is every window closed". */
export const WINDOW_CHECK_INTERVAL_MS = 250;

/**
 * Watch for the moment every window is closed, and report each label that leaves the live set.
 *
 * `platform.windowLabels()` is the live set, not the configured one: a page that opens a second
 * window with `window.create` keeps the app alive after the configured window closes. A platform
 * without that call falls back to the config list, which is the old behaviour rather than none.
 *
 * `notified` is what makes `onClosed` fire once: the check runs on a timer, so a closed window would
 * otherwise fire it every tick until the process ended.
 *
 * `onGone` is called once per label that leaves the live set, whichever way it went, including the
 * title-bar button, which never runs `window.close` (8.5.1).
 */
export function watchWindows(
	config: CrustConfig,
	platform: Platform,
	onClosed: () => void,
	intervalMs: number = WINDOW_CHECK_INTERVAL_MS,
	onGone?: (label: string) => void,
): ReturnType<typeof setInterval> | undefined {
	const labels = platform.windowLabels?.bind(platform);
	if (labels === undefined && config.windows.length === 0) return undefined;
	let notified = false;
	// The previous tick's live set. `undefined` only on the first tick, which must not report every
	// window as newly gone: a watch installed after `ready` would otherwise revoke the tokens it had
	// just minted for windows that were never closed.
	let previous: Set<string> | undefined;
	const handle = setInterval(() => {
		const liveLabels =
			labels !== undefined
				? labels()
				: config.windows
						.filter((window: WindowConfig) => isWindowOpen(platform, window.label))
						.map((window: WindowConfig) => window.label);
		// `windowLabels()` can read empty on an inactive Space even while a window is alive, so a
		// label that any platform read answers for still counts as open here.
		const openSet = new Set(liveLabels);
		for (const window of config.windows) {
			if (isWindowOpen(platform, window.label)) openSet.add(window.label);
		}
		const open = [...openSet];
		if (onGone !== undefined && previous !== undefined) {
			const live = new Set(open);
			for (const label of previous) if (!live.has(label)) onGone(label);
		}
		previous = new Set(open);
		if (open.length > 0 || notified) return;
		notified = true;
		onClosed();
	}, intervalMs);
	handle.unref?.();
	return handle;
}
