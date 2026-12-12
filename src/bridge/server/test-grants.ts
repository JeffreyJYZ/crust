/**
 * Test-run grant augmentation: what a scaffolded app's page may call changes inside a test run,
 * and only inside one. A plain scaffold grants `main` only `app:greet`, so `testing:*` and
 * `window:capture` answer `forbidden` until the user edits `security`. In a gated process the
 * bridge compiles this augmented table instead, and the user's own config object is never mutated.
 *
 * The gate is the canonical `testingEnabled` from `src/plugins/core.ts`, imported directly: no
 * path from that module's import graph leads back to `bridge/server` (its bridge imports stop at
 * `bridge/errors`), so there is no cycle, and one definition of the gate cannot drift from the
 * one that registers the `testing` namespace.
 * `window:create` is deliberately absent: probe-created windows are the user's own config grant.
 *
 * Identity is the production contract. Gate off returns the input itself; gate on with no
 * configured capabilities also returns it itself, because absence already allows everything and
 * an explicit list would restrict an open table.
 */

import type { CapabilityConfig, SecurityConfig } from "../../config/types.ts";
import { type PluginEnv, testingEnabled } from "../../plugins/core.ts";

/** The security shape the bridge compiles. */
export type TestGrantSecurity = Pick<SecurityConfig, "capabilities" | "grants">;

/** The synthetic capability a test run adds; a user capability of this name merges instead of colliding. */
export const TEST_GRANT_CAPABILITY = "crust-test";

/** The exact actions a test run adds, and nothing else. */
export const TEST_GRANT_ACTIONS: readonly string[] = ["testing:*", "window:capture"];

/** Declared labels, the same definition `createWindowCreatePolicy` uses: `windows[]` plus `grants` keys. */
function declaredLabels(
	security: TestGrantSecurity,
	windows: readonly { label: string }[] | undefined,
): Set<string> {
	const declared = new Set<string>((windows ?? []).map((window) => window.label));
	for (const label of Object.keys(security.grants ?? {})) declared.add(label);
	return declared;
}

function withTestActions(capability: CapabilityConfig): CapabilityConfig {
	const actions = [...capability.actions];
	for (const action of TEST_GRANT_ACTIONS) {
		if (!actions.includes(action)) actions.push(action);
	}
	return { name: capability.name, actions };
}

/**
 * The security object the bridge compiles for this run. Pure: the input is either returned
 * itself (gate off, no capabilities, or no declared label) or copied, never mutated. Only
 * declared labels gain the synthetic capability; an undeclared label gains nothing.
 */
export function augmentSecurityForTestRun(
	security: TestGrantSecurity | undefined,
	windows: readonly { label: string }[] | undefined,
	env: PluginEnv = process.env,
): TestGrantSecurity | undefined {
	if (!testingEnabled(env)) return security;
	const capabilities = security?.capabilities;
	if (security === undefined || capabilities === undefined || capabilities.length === 0) {
		return security;
	}
	const declared = declaredLabels(security, windows);
	if (declared.size === 0) return security;

	let merged = false;
	const nextCapabilities = capabilities.map((capability) => {
		if (capability.name !== TEST_GRANT_CAPABILITY) {
			return { name: capability.name, actions: [...capability.actions] };
		}
		merged = true;
		return withTestActions(capability);
	});
	if (!merged) {
		nextCapabilities.push({ name: TEST_GRANT_CAPABILITY, actions: [...TEST_GRANT_ACTIONS] });
	}

	const grants: Record<string, string[]> = {};
	for (const [label, names] of Object.entries(security.grants ?? {})) {
		grants[label] = names.includes(TEST_GRANT_CAPABILITY)
			? [...names]
			: [...names, TEST_GRANT_CAPABILITY];
	}
	for (const label of declared) {
		if (!(label in grants)) grants[label] = [TEST_GRANT_CAPABILITY];
	}
	return { ...security, capabilities: nextCapabilities, grants };
}
