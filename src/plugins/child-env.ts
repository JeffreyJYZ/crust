/**
 * The explicit environment handed to a spawned child. A child can print its environment and the page
 * reads child output, so inheriting everything would hand a page every runtime secret — including
 * the dev handshake path and the crash-guard token. Only the base variables below pass by default;
 * an app opts in to more names with `envPassthrough`. The source environment is never mutated.
 */

import { DEV_HANDSHAKE_FILE_VAR } from "../dev-handshake-path.ts";
import { GUARD_TOKEN_VAR } from "../runtime-crash-guard-token.ts";
import { BRIDGE_TOKEN_VAR } from "../vite.ts";

/**
 * One removal list for every secret a child must never see. Scrubbed after the overlay and the
 * passthrough list, so neither can put a secret back.
 */
export const CHILD_SECRET_VARS: readonly string[] = [
	BRIDGE_TOKEN_VAR,
	DEV_HANDSHAKE_FILE_VAR,
	GUARD_TOKEN_VAR,
];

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
		if (CHILD_SECRET_VARS.includes(key)) {
			// Config validation rejects this; a direct caller still gets told, never silently honoured.
			if (passthrough.includes(key))
				console.warn(`crust childEnv: ${key} is always removed from children`);
			continue;
		}
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	for (const [key, value] of Object.entries(overlay)) {
		if (!CHILD_SECRET_VARS.includes(key)) env[key] = value;
	}
	return env;
}
