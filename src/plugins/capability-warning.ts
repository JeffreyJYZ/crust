/**
 * The one line an app that relies on the allow-all capability default needs to see on its first
 * launch back. `security.capabilities` absent or empty allows every command, so a page that holds
 * no declared capability can still call anything — including the plugin the app just opted into.
 *
 * The dangerous pair is the allow-all default beside a plugin whose only guard is its own config,
 * which is exactly `updater`: a page may call `updater:check` / `updater:download` freely, and the
 * refusal that protects them (`updater.pubkey`) is a config key rather than a grant. Narrowing the
 * table without pinning the key, or pinning the key beside an allow-all table, leaves one half open.
 *
 * Reads no files and refuses nothing — a working app keeps working. It only makes the half-safe
 * pair visible at launch instead of at the first refused call, the way `updater-trust-warning.ts`
 * does for the missing trust root.
 */

import type { SecurityConfig, UpdaterConfig } from "@/config";
import { logEvent } from "@/logging/logger";
import { warnUpdaterTrust } from "@/plugins/updater-trust-warning.ts";

/** True when the capability table is absent or empty, i.e. the bridge is open to every command. */
export function allowsEverything(security: SecurityConfig | undefined): boolean {
	return (security?.capabilities?.length ?? 0) === 0;
}

/**
 * Warn once at startup when the allow-all default is in force, naming the two edits an author
 * needs. The capability half is the one no other diagnostic mentions: `updater.no-trust-root`
 * fires on the updater half alone and reads as an updater problem when it is one of two.
 */
export function warnOpenCapabilities(security: SecurityConfig | undefined): void {
	if (!allowsEverything(security)) return;
	logEvent({
		level: "warn",
		source: "plugin",
		event: "security.capabilities-open",
		msg: "security.capabilities is absent or empty, so every command is allowed to every window; declare capabilities and per-label grants, and narrow the plugin whose only other guard is its config (for example updater.pubkey)",
		fields: { grants: Object.keys(security?.grants ?? {}).length },
	});
}

/**
 * Both launch-time diagnostics, in the order an author reads them: the updater's missing trust
 * root first (it names a config the app already has), then the open capability table, which is why
 * the updater half matters at all. Neither refuses anything.
 */
export function warnStartupRisks(
	updater: UpdaterConfig | undefined,
	security: SecurityConfig | undefined,
): void {
	warnUpdaterTrust(updater);
	warnOpenCapabilities(security);
}
