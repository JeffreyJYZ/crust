/**
 * The deep-link drain arm: the one candidate from `src/` this probe can actually turn off.
 *
 * `src/app-loop.ts:120` arms a `setInterval(..., PUMP_INTERVAL_MS)` (16 ms) that calls
 * `takePendingUrl()` on every tick for the whole life of the app. The host half of the hitch probe
 * records tick gaps rather than work per tick, so it cannot see that cost; this arm does not record
 * anything either, it exists so the same page run can be repeated with the timer present and absent
 * and the two stall lists compared. It adds no drain of its own when off, so "off" is the plain
 * baseline the probe already measured.
 *
 * It changes no `src/` file: the timer is armed by the probe, so the probe is what decides whether an
 * equivalent one runs beside the page.
 */
import { darwinDeepLinkAdapter } from "@/platform/darwin/deep-link.ts";

/** The interval `src/app-loop.ts` uses for the drain, kept here so the arm matches it. */
export const DRAIN_MS = 16;

export interface DrainHandle {
	/** How many ticks the drain ran. */
	ticks(): number;
	stop(): void;
}

/**
 * Arm the same drain `installLaunchDeepLink` arms, or nothing at all. A run with `enabled` false is
 * the baseline: identical page, identical window, no 16 ms timer on the host thread.
 */
export function armDrain(enabled: boolean): DrainHandle {
	if (!enabled) return { ticks: () => 0, stop: () => undefined };
	let count = 0;
	const pending = darwinDeepLinkAdapter();
	const timer = setInterval(() => {
		count += 1;
		// The same call the app loop makes every tick; its answer is irrelevant without a launch URL.
		pending.takePendingUrl();
	}, DRAIN_MS);
	timer.unref?.();
	return {
		ticks: () => count,
		stop: () => clearInterval(timer),
	};
}
