/**
 * The launch sequence around the windows: the deep-link delegate and the run loop before the
 * first window, then the mounts behind the first painted turn and `ready`. Split from
 * `app-loop.ts` at the line cap; the pieces it calls stay there.
 */
import type { CrustConfig } from "@/config";
import { attachDeepLinkDelivery, queueDeepLink } from "./app-deep-link.ts";
import { type MountTask, pumpForFirstPaint, runMounts } from "./app-loop.ts";
import { type Platform, PUMP_INTERVAL_MS } from "./app-types.ts";

/**
 * A deep link arrives before any page exists: the launch URL is claimed here, and the plugin's
 * `url()` answers it once a page asks. Nothing on a platform without the concept.
 */
export async function installLaunchDeepLink(): Promise<void> {
	if (process.platform !== "darwin") return;
	const link = await import("@/platform/darwin/deep-link");
	link.installDeepLinkHandler();
	attachDeepLinkDelivery();
	const launched = link.takeLaunchUrl();
	if (launched) queueDeepLink(launched);
	// A later URL is only stored by the native delegate. The C buffer is process-wide, so a fresh
	// adapter drains the same one the delegate filled; hand each URL to the app-wide sink on the
	// pump tick rather than letting it age there. The timer is unref'd: watching must not keep a
	// windowless app alive.
	const pending = link.darwinDeepLinkAdapter();
	const drain = setInterval(() => {
		const url = pending.takePendingUrl();
		if (!url) return;
		// `queueDeepLink` refuses malformed and foreign URLs itself; this catch is for a custom
		// link implementation that still throws, so one bad URL cannot kill the pump timer.
		try {
			queueDeepLink(url);
		} catch (error) {
			const text = error instanceof Error ? error.message : String(error);
			console.warn(`  deep-link refused ${JSON.stringify(url)}: ${text}`);
		}
	}, PUMP_INTERVAL_MS);
	drain.unref?.();
}

/**
 * Install the deep-link delegate, then start the run loop before the launch tail. The first
 * window issues its document request before it returns, and the bridge that answers it runs on
 * this thread, so AppKit must already be pumping while `finishLaunching`, the menu install and
 * the mounts run, or the fetch waits behind all of them. The returned stop is for a launch that
 * fails after this point: the pump timer would keep the process alive with its windows closed.
 */
export async function beginLaunch(platform: Platform): Promise<() => void> {
	// The delegate first: the run loop must never turn before an opening URL can be recorded.
	await installLaunchDeepLink();
	platform.pump(PUMP_INTERVAL_MS);
	return () => platform.stopPump?.();
}

/**
 * The pump is already running from `beginLaunch`: wait for the first painted turn when the
 * platform can report one, run every deferred mount, then emit `ready`. A platform with no
 * paint report mounts at once, which is its old order. A throw is the caller's to close and
 * rethrow.
 */
export async function mountAfterFirstPaint(
	platform: Platform,
	mounts: readonly MountTask[],
	config: CrustConfig,
	emitReady: () => Promise<void>,
): Promise<void> {
	if (mounts.length > 0) await pumpForFirstPaint(platform);
	await runMounts(mounts, config);
	await emitReady();
}
