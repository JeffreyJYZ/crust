/**
 * `testing.space` as process state, beside the activation policy it is configured next to.
 *
 * It lives here rather than being threaded through constructors because two different layers read
 * it: the runtime decides at launch whether the platform can do it at all, and the darwin window
 * creation path decides per window, after the window exists and only then. One value, set once
 * before the platform is built.
 *
 * The refusal is the point. A probe that asked not to be on the human's Space must not quietly
 * appear there, so a platform that cannot place a window answers `not-implemented` with what it
 * would need, and the launch fails naming the key instead of running on the current Space.
 */

import type { TestingSpace } from "@/config";
import { CrustError } from "@/bridge/errors";
import { isTestRun } from "@/test-run.ts";

/**
 * The env layer's name. Set by the `crust test`/`crust capture` supervisor in the child env
 * (`"own"`); a framework-owned input, never user config, so an unreadable value is ignored
 * rather than a launch failure. Read on darwin only, the one platform with the Space API.
 */
export const TESTING_SPACE_ENV_VAR = "CRUST_TESTING_SPACE";

let configured: TestingSpace | undefined;

/**
 * Resolve the stored space mode: explicit config `"own"` stands, then a validated
 * `CRUST_TESTING_SPACE` on darwin only, then absent (windows on the current Space). Outside a
 * test run the env layer is ignored entirely. `"own"` is the only value in the vocabulary, so
 * anything else in the env is garbage and falls through.
 */
export function resolveTestingSpace(
	space: TestingSpace | undefined,
	envValue: string | undefined,
	platform: string,
	testRun: boolean,
): TestingSpace | undefined {
	if (space !== undefined) return space;
	if (!testRun || platform !== "darwin") return undefined;
	return envValue === "own" ? "own" : undefined;
}

/** Record the resolved space mode. Absent is today's behaviour: windows on the current Space. */
export function setTestingSpace(
	space: TestingSpace | undefined,
	env: Record<string, string | undefined> = process.env,
	platform: string = process.platform,
): void {
	configured = resolveTestingSpace(space, env[TESTING_SPACE_ENV_VAR], platform, isTestRun(env));
}

export function testingSpace(): TestingSpace | undefined {
	return configured;
}

/** Test seam: one process, one policy, and a suite must be able to start over. */
export function resetSpacePolicy(): void {
	configured = undefined;
}

/**
 * Refuse a launch that asked for a Space this platform cannot provide. Called before any window
 * exists, so the failure is the launch's and not one window's; the message names the key and the
 * one platform that can, rather than leaving the probe on the human's Space.
 */
export function requireSpaceSupport(platform: string): void {
	if (configured !== "own" || platform === "darwin") return;
	throw new CrustError(
		"not-implemented",
		`crust: testing.space "own" needs private SkyLight Space calls (SLSMoveWindowsToManagedSpace), which this ${platform} platform does not have`,
		{ requires: "SLSMoveWindowsToManagedSpace on darwin; testing.space is refused elsewhere" },
	);
}
