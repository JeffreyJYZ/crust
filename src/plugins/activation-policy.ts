/**
 * `testing.activation` as process state: the activation policy a test run runs under.
 *
 * Two worlds, one rule. In production this value is ignored and `app.activate` decides. In a test
 * run `app.activate` is ignored unless this value says `inherit`, and the default is `on-demand`,
 * which launches without activating and raises the app once on the first accessibility read that
 * needs it.
 *
 * It lives in one module because both halves of the launch read it and neither owns the other: the
 * platform decides whether a window create may raise the app, and the accessibility plugin decides
 * whether a tree read may answer and whether it may raise once. One value, set once by the runtime
 * before the platform exists, rather than a config threaded through five constructors.
 */

import type { ActivateMode, TestingActivation } from "@/config";
import { isTestRun } from "@/test-run.ts";

/** A test run with no key is `on-demand`, the one value that never activates at launch. */
let configured: TestingActivation = "on-demand";
/** Process-wide: `on-demand` means the first read that needs the app active, not one per plugin. */
let demanded = false;
/** The platform's one activation call, installed by the runtime's darwin arm. */
let raise: (() => void) | undefined;

/** Record the config's policy. Absent is `on-demand`, a test run's default. */
export function setTestingActivation(mode: TestingActivation | undefined): void {
	configured = mode ?? "on-demand";
}

/** Install the call `on-demand` makes. Absent on a platform with no activation concept. */
export function setActivationRaise(fn: (() => void) | undefined): void {
	raise = fn;
}

export function testingActivation(): TestingActivation {
	return configured;
}

/** Test seam: one process, one launch policy, and a suite must be able to start over. */
export function resetActivationPolicy(): void {
	configured = "on-demand";
	demanded = false;
	raise = undefined;
}

/**
 * The one rule. Production returns `app.activate` unchanged and ignores `testing.activation`.
 * A test run ignores `app.activate` unless the key says `inherit`: `always` forces activation, while
 * `never` and `on-demand` both launch without activating and differ only in what a read does.
 */
export function resolveActivateMode(
	appMode: ActivateMode | undefined,
	testing: TestingActivation,
	testRun: boolean,
): ActivateMode | undefined {
	if (!testRun) return appMode;
	if (testing === "always") return "always";
	if (testing === "inherit") return appMode;
	return "never";
}

/** The launch mode this process runs under, from its own policy and test-run state. */
export function launchActivateMode(mode: ActivateMode | undefined): ActivateMode | undefined {
	return resolveActivateMode(mode, configured, isTestRun());
}

/** True when a test run's accessibility read must refuse by name rather than answer an empty tree. */
export function activationRefused(): boolean {
	return isTestRun() && configured === "never";
}

/**
 * The one activation a test run's `on-demand` allows, for the first read that needs the app active.
 * `never` never may, `inherit` and `always` activate at launch, and production is not governed by
 * this key.
 */
export function demandActivation(): void {
	if (!isTestRun() || configured !== "on-demand" || demanded || raise === undefined) return;
	demanded = true;
	raise();
}
