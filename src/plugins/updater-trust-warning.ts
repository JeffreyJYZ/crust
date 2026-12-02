/**
 * The one line an app that shipped a digest-only updater needs to see on its first launch after the
 * trust-root change. Without it the upgrade is silent until a user clicks update and `check` refuses:
 * the plugin self-gates at run time, and nothing in a built app can edit its own config.
 *
 * Reads no files and refuses nothing — it only makes the failure diagnosable, the way the vault's
 * `stronghold-legacy.ts` does for a missing secret.
 */

import { logEvent } from "@/logging/logger";

import type { UpdaterConfig } from "@/config";

/** Warn once at startup when an `updater` section can never get past the trust gate. */
export function warnUpdaterTrust(updater: UpdaterConfig | undefined): void {
	if (updater === undefined || updater.pubkey !== undefined || updater.allowUnsigned === true) {
		return;
	}
	logEvent({
		level: "warn",
		source: "plugin",
		event: "updater.no-trust-root",
		msg: "updater has neither pubkey nor allowUnsigned: true, so check and download will refuse; pin updater.pubkey, or set updater.allowUnsigned: true to keep digest-only updates",
		fields: { endpoint: updater.endpoint ?? null },
	});
}
