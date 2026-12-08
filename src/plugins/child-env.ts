/**
 * The explicit environment handed to a spawned child. A child can print its environment and the page
 * reads child output, so inheriting everything would hand a page every runtime secret, including
 * the dev handshake path and the crash-guard token. Only the base variables below pass by default;
 * an app opts in to more names with `envPassthrough`. The source environment is never mutated.
 */

import { DEV_HANDSHAKE_FILE_VAR } from "../dev-handshake-path.ts";
import { GUARD_TOKEN_VAR } from "../runtime-crash-guard-token.ts";
import { BRIDGE_TOKEN_VAR } from "../dev-handshake-path.ts";

/**
 * One removal list for every secret a child must never see. Scrubbed after the overlay and the
 * passthrough list, so neither can put a secret back.
 */
export const CHILD_SECRET_VARS: readonly string[] = [
	BRIDGE_TOKEN_VAR,
	DEV_HANDSHAKE_FILE_VAR,
	GUARD_TOKEN_VAR,
];

/**
 * Windows environment names are case-insensitive, so `crust_bridge_token` reaches
 * `process.env` as the bridge token. Fold both sides, as `shell-env.ts` does for its injection
 * list, or the filter is decorative on the one platform where the spelling differs.
 */
const SECRET_FOLDED: readonly string[] = CHILD_SECRET_VARS.map((name) => name.toUpperCase());

/** Whether a name names a secret, whatever case the caller wrote it in. */
export function isChildSecret(name: string): boolean {
	return SECRET_FOLDED.includes(name.toUpperCase());
}

/** The variables a spawned program normally needs to run; nothing else crosses by default. */
const CHILD_BASE_VARS: readonly string[] = [
	"PATH",
	"HOME",
	"TMPDIR",
	"TMP",
	"TEMP",
	"LANG",
	"LC_ALL",
	"SHELL",
	"USER",
	// Identity, not secret: `login(1)` and several tools read LOGNAME where they would read USER,
	// and an allowlisted `git`/`ssh` needs SSH_AUTH_SOCK to reach the user's agent at all.
	"LOGNAME",
	"SSH_AUTH_SOCK",
	// `USERPROFILE` is the Windows `HOME`; without it a Windows child starts with no profile dir.
	"USERPROFILE",
	"SystemRoot",
];

/**
 * Build the child environment from an explicit allowlist, then apply the caller's overlay.
 * `passthrough` names extra variables to copy from the runtime; a secret name is always skipped.
 */
export function childEnv(
	overlay: Record<string, string> = {},
	passthrough: readonly string[] = [],
): Record<string, string> {
	const env: Record<string, string> = {};
	for (const key of new Set([...CHILD_BASE_VARS, ...passthrough])) {
		if (isChildSecret(key)) {
			// Config validation rejects this; a direct caller still gets told, never silently honoured.
			if (passthrough.includes(key))
				console.warn(`crust childEnv: ${key} is always removed from children`);
			continue;
		}
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	for (const [key, value] of Object.entries(overlay)) {
		if (!isChildSecret(key)) env[key] = value;
	}
	return env;
}
