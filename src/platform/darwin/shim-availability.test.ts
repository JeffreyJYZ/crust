/**
 * The shippability predicate, proven without compiling or launching a bundle. The four shapes are
 * the ones the e2e drives: dev source checkout, compiled harness under CRUST_TEST=1, shipped bundle,
 * and a process with no sources at all. The refusal code stays `occlusion-unavailable` in lane B;
 * this suite nails the message that distinguishes "shipped" from "selector absent".
 */
import { describe, expect, test } from "bun:test";
import { shimSourcesAvailable } from "./shim-availability.ts";
import { HOLD_OCCLUSION_UNAVAILABLE, HOLD_PRODUCTION_UNAVAILABLE } from "./occlusion.ts";

const DEV = { production: false, onDisk: true, embedded: true, harness: false };
const COMPILED_HARNESS = { production: false, onDisk: false, embedded: true, harness: true };
const COMPILED_SHIPPED = { production: false, onDisk: false, embedded: true, harness: false };
const NOTHING = { production: false, onDisk: false, embedded: false, harness: false };

describe("harness-only shim availability", () => {
	test("a compiled harness with embedded C assets is allowed under CRUST_TEST=1", () => {
		expect(shimSourcesAvailable(COMPILED_HARNESS)).toBe(true);
	});

	test("a shipped bundle is refused, with the production message unchanged", () => {
		expect(shimSourcesAvailable(COMPILED_SHIPPED)).toBe(false);
		expect(HOLD_PRODUCTION_UNAVAILABLE).toContain("production bundle");
		expect(HOLD_PRODUCTION_UNAVAILABLE).not.toBe(HOLD_OCCLUSION_UNAVAILABLE);
	});

	test("nothing reachable is refused under the same occlusion-unavailable code", () => {
		expect(shimSourcesAvailable(NOTHING)).toBe(false);
		expect(HOLD_PRODUCTION_UNAVAILABLE).toContain("occlusion hold is unavailable");
	});

	test("CRUST_TEST unset is refused in a compiled app even with sources embedded", () => {
		expect(shimSourcesAvailable({ ...COMPILED_HARNESS, harness: false })).toBe(false);
	});

	test("production mode refuses even a source checkout with every source present", () => {
		expect(shimSourcesAvailable({ ...DEV, production: true })).toBe(false);
	});

	test("a source checkout keeps capture prime available without the gate", () => {
		expect(shimSourcesAvailable(DEV)).toBe(true);
	});
});
