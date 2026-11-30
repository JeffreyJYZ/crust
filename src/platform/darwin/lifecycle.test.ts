/**
 * The macOS lifecycle adapter, proven without AppKit: every event is a bit the
 * fake shim reports, and the settle handshake is one counter. A static check on
 * the C unit proves the delegate actually installs the four selectors and the
 * NSTerminateLater reply, since compiling it here would install a delegate.
 */

import { describe, expect, test } from "bun:test";
import { cc, FFIType } from "bun:ffi";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	darwinLifecycleSource,
	type LifecycleShim,
	LIFECYCLE_BITS,
	lifecycleEventsFromMask,
} from "@/platform/darwin/lifecycle.ts";
import shimSource from "./shim/95_deeplink.c" with { type: "text" };
import lifecycleUnitSource from "./shim/117_lifecycle.c" with { type: "text" };

function shim(overrides: Partial<LifecycleShim> = {}): LifecycleShim {
	return { take: () => 0, settle: () => 0, ...overrides };
}

describe("lifecycleEventsFromMask", () => {
	test("decodes each bit in order and ignores unknown bits", () => {
		expect(lifecycleEventsFromMask(0)).toEqual([]);
		expect(lifecycleEventsFromMask(LIFECYCLE_BITS.activate)).toEqual(["activate"]);
		expect(lifecycleEventsFromMask(LIFECYCLE_BITS.reopen)).toEqual(["reopen"]);
		expect(
			lifecycleEventsFromMask(
				LIFECYCLE_BITS.activate |
					LIFECYCLE_BITS.beforeQuit |
					LIFECYCLE_BITS.willQuit |
					LIFECYCLE_BITS.reopen,
			),
		).toEqual(["activate", "before-quit", "will-quit", "reopen"]);
		expect(lifecycleEventsFromMask(0x8000)).toEqual([]);
	});
});

describe("darwinLifecycleSource", () => {
	test("take drains the native mask and settle acknowledges a deferred quit", () => {
		let mask = LIFECYCLE_BITS.beforeQuit | LIFECYCLE_BITS.willQuit;
		let settles = 0;
		const source = darwinLifecycleSource(
			shim({
				take: () => mask,
				settle: () => ++settles,
			}),
		);
		expect(source.take()).toEqual(["before-quit", "will-quit"]);
		source.settle?.();
		mask = 0;
		expect(source.take()).toEqual([]);
		expect(settles).toBe(1);
	});
});

describe("the C app delegate", () => {
	test("registers all four lifecycle selectors and cancels termination for JS to drive", () => {
		const source = `${shimSource}\n${lifecycleUnitSource}`;
		for (const selector of [
			"applicationDidBecomeActive:",
			"applicationShouldTerminate:",
			"applicationWillTerminate:",
			"applicationShouldHandleReopen:hasVisibleWindows:",
		]) {
			expect(source).toContain(selector);
		}
		// NSTerminateLater parks AppKit in a nested run loop that never runs the JS timer owing the
		// reply, so a windowless app cannot quit. Cancel and let the drained bit drive app.quit().
		expect(source).toContain("NSTerminateCancel");
		expect(lifecycleUnitSource).not.toContain("replyToApplicationShouldTerminate:");
		expect(source).toContain("crust_lifecycle_take");
		expect(source).toContain("crust_lifecycle_immediate");
	});

	test.skipIf(process.platform !== "darwin")(
		"the compiled delegate cancels the first quit and allows the JS-driven one",
		() => {
			/** Wrappers call the static IMPs directly: no delegate is installed and no window opens. */
			const probes = `
int lc_probe_terminate(void) { return (int)lc_should_terminate(0, 0, 0); }
signed char lc_probe_reopen(void) { return lc_should_reopen(0, 0, 0, 0); }
`;
			const dir = mkdtempSync(join(tmpdir(), "crust-lc-probe-"));
			const file = join(dir, "unit.c");
			writeFileSync(file, `${shimSource}\n${lifecycleUnitSource}\n${probes}\n`);
			const I32 = FFIType.i32;
			const unit = cc({
				source: file,
				flags: ["-framework", "AppKit", "-framework", "Foundation"],
				symbols: {
					lc_probe_terminate: { args: [], returns: I32 },
					lc_probe_reopen: { args: [], returns: I32 },
					crust_lifecycle_take: { args: [], returns: I32 },
					crust_lifecycle_immediate: { args: [], returns: FFIType.void },
					crust_lifecycle_settle: { args: [], returns: I32 },
				},
			}) as unknown as {
				symbols: {
					lc_probe_terminate: () => number;
					lc_probe_reopen: () => number;
					crust_lifecycle_take: () => number;
					crust_lifecycle_immediate: () => void;
					crust_lifecycle_settle: () => number;
				};
			};
			// The user's Quit: cancel immediately, leaving JS to drain and run the save listeners.
			expect(unit.symbols.lc_probe_terminate()).toBe(0); // NSTerminateCancel
			expect(unit.symbols.crust_lifecycle_take()).toBe(LIFECYCLE_BITS.beforeQuit);
			// No deferred reply exists any more; a stale settle must never end the app early.
			expect(unit.symbols.crust_lifecycle_settle()).toBe(0);
			// The JS quit's second -terminate: goes through, so AppKit can finish terminating.
			unit.symbols.crust_lifecycle_immediate();
			expect(unit.symbols.lc_probe_terminate()).toBe(1); // NSTerminateNow
			expect(unit.symbols.crust_lifecycle_take()).toBe(0);
			// A Dock click records reopen and answers YES so AppKit activates the app.
			expect(unit.symbols.lc_probe_reopen()).toBe(1);
			expect(unit.symbols.crust_lifecycle_take()).toBe(LIFECYCLE_BITS.reopen);
		},
	);
});
