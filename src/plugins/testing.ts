/**
 * `crust:testing`, drive and observe a running window's page from inside that page.
 *
 * Every command runs one JavaScript expression through the platform's
 * `-evaluateJavaScript:completionHandler:` and answers what the page said. Input is therefore
 * ordinary DOM: `click()` and `dispatchEvent` in the window's own webview, never a `CGEvent`, never
 * the human's cursor, and never an Accessibility or Screen Recording grant.
 *
 * The namespace is **gated**: `core.ts` registers it only when `process.env.CRUST_TEST === "1"`, so a
 * normal `crust build` has no `testing` handler at all and a page calling it gets `unknown-plugin`
 * like any unregistered namespace. A test environment signals itself with one variable rather than a
 * config key, because a config key would ship in the app's own `crust.config.ts` and turn the gate
 * into a setting somebody could leave on.
 *
 * The native half is one method, so a platform with no webview answers `not-implemented` naming the
 * call instead of pretending. `setTestingAdapter` is the seam the runtime uses to install the darwin
 * adapter once, after its platform exists; without it every command answers that same refusal.
 * Capabilities need no wiring of their own: a `testing` grant is the same `testing:*` pattern every
 * other namespace uses, and an unregistered namespace is never reachable to grant.
 *
 * `hold`/`release` are the one command pair that does not evaluate a script: a harness-only,
 * long-lived hold of both private bits, keyed by a required label. Their registry lives in the
 * platform (`occlusion.ts`); this file owns the production guard, the argument readers and the
 * `TestingAdapter` seam, so a suite can prove every refusal with no GUI and no focus change.
 */

import {
	HOLD_PRODUCTION_UNAVAILABLE,
	type HoldRegistry,
	holdRegistry,
	type OcclusionSender,
} from "@/platform/darwin/occlusion.ts";
import type { WebviewFor } from "@/platform/darwin/webview-target.ts";

import { definePlugin, type NotImplemented, type PluginDefinition } from "./define";
import { missingHold, requireHoldLabel, requireTtl } from "./testing-args";
import { dndCommands } from "./testing-dnd";
import { driveCommands } from "./testing-drive";
import { evalCommands } from "./testing-eval-command";
import type { HoldMethods } from "./testing-hold-types.ts";
import { observeCommands } from "./testing-observe";
import { createRunner } from "./testing-run";
import { scrollCommands } from "./testing-scroll-commands";
import { windowCommands } from "./testing-window";
import type {
	TestingAdapter,
	TestingCommands,
	TestingFailure,
	TestingHoldArgs,
	TestingReleaseArgs,
} from "./testing-types";

export * from "./testing-args";
export * from "./testing-observe";
export type * from "./testing-types";

/** The adapter installed by the runtime once its platform exists, if any. */
let installed: TestingAdapter | undefined;

/** Install the platform's evaluator. `undefined` removes it, which is what a test's teardown wants. */
export function setTestingAdapter(adapter: TestingAdapter | undefined): void {
	installed = adapter;
}

/** What the hold pair needs from a platform; injected so no suite touches native code. */
export interface HoldSupport {
	readonly available: boolean;
	readonly registry: HoldRegistry;
	readonly occlusion?: OcclusionSender;
	readonly prime?: OcclusionSender;
}

/**
 * Build the pair over lane A's registry: it owns the TTL, duplicate check, both holders and every
 * rollback. Here only the production guard and the window resolver are added, before any send.
 */
export function createHoldMethods(web: WebviewFor, support: HoldSupport): HoldMethods {
	return {
		hold: async (label, ttlMs) => {
			if (!support.available)
				return {
					ok: false,
					code: "occlusion-unavailable",
					message: HOLD_PRODUCTION_UNAVAILABLE,
				};
			let view: number;
			try {
				const resolved = web(label);
				if (resolved === null || resolved === 0)
					return {
						ok: false,
						code: "unknown-window",
						message: `crust: testing.hold: no window labelled ${JSON.stringify(label)}`,
					};
				view = resolved;
			} catch (error) {
				return {
					ok: false,
					code: "unknown-window",
					message: error instanceof Error ? error.message : String(error),
				};
			}
			return support.registry.acquire({
				label,
				view,
				ttlMs,
				occlusion: (target, enabled) =>
					typeof support.occlusion === "function"
						? Boolean(support.occlusion(target, enabled))
						: false,
				prime: (target, enabled) =>
					typeof support.prime === "function"
						? Boolean(support.prime(target, enabled))
						: false,
			});
		},
		release: async (label) => support.registry.release(label),
	};
}

/** The darwin holders and singleton registry, resolved lazily so a non-darwin process loads. */
export async function defaultHoldSupport(): Promise<HoldSupport> {
	const snapshot = await import("@/platform/darwin/snapshot.ts");
	const shim = snapshot.darwinSnapshotShim();
	return {
		available: snapshot.primeAvailable(),
		registry: holdRegistry,
		occlusion: shim.occlusion,
		prime: shim.prime,
	};
}

/** The two validation-first commands; an adapter without the pair is refused by name. */
function holdCommands(native: () => TestingAdapter | undefined) {
	return {
		hold: async (args: TestingHoldArgs) => {
			const label = requireHoldLabel("hold", args?.label);
			const ttlMs = requireTtl(args?.ttlMs);
			const adapter = native();
			if (adapter === undefined || typeof adapter.hold !== "function")
				return missingHold("hold");
			return adapter.hold(label, ttlMs);
		},
		release: async (args: TestingReleaseArgs) => {
			const label = requireHoldLabel("release", args?.label);
			const adapter = native();
			if (adapter === undefined || typeof adapter.release !== "function")
				return missingHold("release");
			return adapter.release(label);
		},
	};
}

/**
 * Build the namespace. An explicit adapter wins; otherwise the one `setTestingAdapter` installed is
 * used, resolved per call so a window created after registration is still reachable.
 */
export function createTestingPlugin(
	adapter?: TestingAdapter,
): PluginDefinition<"testing", TestingCommands> {
	const native = (): TestingAdapter | undefined => adapter ?? installed;
	const run = createRunner(native);
	return definePlugin({
		name: "testing",
		commands: {
			...driveCommands(run),
			...dndCommands(run),
			...evalCommands(native),
			...observeCommands(run),
			...scrollCommands(run),
			...windowCommands(native),
			...holdCommands(native),
		},
	}) as PluginDefinition<"testing", TestingCommands>;
}

/** The default registration: no adapter, so every command names the call it is missing. */
export const testingPlugin = createTestingPlugin();
