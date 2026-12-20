/**
 * `testing.activation` as process state: the activation policy a test run runs under.
 *
 * Two worlds, one rule. In production this value is ignored and `app.activate` decides. In a test
 * run `app.activate` is ignored unless this value says `inherit`, and the default is `on-demand`,
 * which launches without activating and raises the app once on the first accessibility read that
 * needs it. A test-command run adds one layer between config and that default: a validated
 * `CRUST_TESTING_ACTIVATION` downgrades everything but explicit `always` to `never`.
 *
 * It lives in one module because both halves of the launch read it and neither owns the other: the
 * platform decides whether a window create may raise the app, and the accessibility plugin decides
 * whether a tree read may answer and whether it may raise once. One value, set once by the runtime
 * before the platform exists, rather than a config threaded through five constructors.
 */

import type { ActivateMode, TestingActivation } from "@/config";
import { isTestRun } from "@/test-run.ts";

/**
 * The env layer's name. Set by the `crust test`/`crust capture` supervisor in the child env
 * (`"never"`); a framework-owned presence signal, never user config, so an unreadable value is
 * ignored rather than a launch failure.
 */
export const TESTING_ACTIVATION_ENV_VAR = "CRUST_TESTING_ACTIVATION";

/** The env layer's vocabulary: the same four values `testing.activation` accepts. */
const ACTIVATION_VALUES: readonly TestingActivation[] = ["never", "on-demand", "inherit", "always"];

/** A test run with no key is `on-demand`, the one value that never activates at launch. */
let configured: TestingActivation = "on-demand";
/** Process-wide: `on-demand` means the first read that needs the app active, not one per plugin. */
let demanded = false;
/** The platform's one activation call, installed by the runtime's darwin arm. */
let raise: (() => void) | undefined;

/**
 * Resolve the stored policy in order: explicit config `"always"` stands (the one opt-in),
 * then the env layer, then the config value, then `on-demand`. A present and known
 * `CRUST_TESTING_ACTIVATION` forces `"never"`, so `inherit`, `on-demand` and absent all
 * downgrade under the test commands; an unknown value is ignored, never coerced. Outside a
 * test run (`isTestRun()` false: neither `CRUST_TEST` nor `NODE_ENV` set) the env layer is
 * ignored entirely and the config value stands as recorded.
 */
export function resolveTestingActivation(
	mode: TestingActivation | undefined,
	envValue: string | undefined,
	testRun: boolean,
): TestingActivation {
	// Aliases accepted by the config validator ("none" -> "never", "auto" -> "inherit")
	// may still reach here from an unvalidated config; normalise before anything else.
	const canonical = mode === "none" ? "never" : mode === "auto" ? "inherit" : mode;
	if (!testRun) return canonical ?? "on-demand";
	if (canonical === "always") return "always";
	if (envValue !== undefined && ACTIVATION_VALUES.includes(envValue as TestingActivation)) {
		return "never";
	}
	return canonical ?? "on-demand";
}

/** Record the resolved policy. Absent is `on-demand`, a test run's default. */
export function setTestingActivation(
	mode: TestingActivation | undefined,
	env: Record<string, string | undefined> = process.env,
): void {
	configured = resolveTestingActivation(mode, env[TESTING_ACTIVATION_ENV_VAR], isTestRun(env));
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
	const canonical = testing === "none" ? "never" : testing === "auto" ? "inherit" : testing;
	if (!testRun) return appMode;
	if (canonical === "always") return "always";
	if (canonical === "inherit") return appMode;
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
