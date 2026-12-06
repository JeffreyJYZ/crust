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

let configured: TestingSpace | undefined;

/** Record the config's space mode. Absent is today's behaviour: windows on the current Space. */
export function setTestingSpace(space: TestingSpace | undefined): void {
	configured = space;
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
