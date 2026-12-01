/**
 * The environment handed to a spawned child: a copy of the runtime's with the dev bridge token removed.
 * `crust dev` puts a non-seeding document token in `CRUST_BRIDGE_TOKEN` for its own frontend hand-off;
 * a child can print its environment and the page can read child output, so neither spawn path should
 * pass that value on. The source environment is never mutated.
 */

import { BRIDGE_TOKEN_VAR } from "../vite.ts";

/**
 * Copy the environment, apply the caller's overlay as the spawn sites already did, then drop the token.
 * Deleting after the overlay means an overlay cannot put the token back; every other overlay value
 * still wins, so the shell's `plan.env` behaviour is unchanged.
 */
export function childEnv(overlay: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = { ...(process.env as Record<string, string>), ...overlay };
	delete env[BRIDGE_TOKEN_VAR];
	return env;
}
