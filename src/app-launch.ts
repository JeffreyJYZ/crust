/**
 * The launch tail after the windows exist: pump to the first painted frame so the mounts do
 * not gate it, run them, then emit `ready`. Split from `app-loop.ts` at the line cap; the
 * pieces it calls stay there.
 */
import type { CrustConfig } from "@/config";
import { type MountTask, pumpForFirstPaint, runMounts } from "./app-loop.ts";
import { type Platform, PUMP_INTERVAL_MS } from "./app-types.ts";

/**
 * Pump to the first painted frame when the platform can report one, run every deferred mount,
 * emit `ready`, and start the pump if it is not already running. A platform without a paint
 * report keeps the old order: mounts, ready, then the pump. A throw is the caller's to close
 * and rethrow.
 */
export async function mountAfterFirstPaint(
	platform: Platform,
	mounts: readonly MountTask[],
	config: CrustConfig,
	emitReady: () => Promise<void>,
): Promise<void> {
	const pumping = mounts.length > 0 && (await pumpForFirstPaint(platform));
	await runMounts(mounts, config);
	await emitReady();
	if (!pumping) platform.pump(PUMP_INTERVAL_MS);
}
