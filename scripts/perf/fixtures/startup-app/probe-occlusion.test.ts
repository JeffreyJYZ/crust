import { describe, expect, test } from "bun:test";
import { probeOcclusionEnabled } from "./probe-occlusion.ts";

/**
 * The gate is the shipped-path protection: both flags are launcher environment,
 * each exactly "1", so neither a crust.config.ts nor a normal user launch of a
 * built app can turn the private occlusion selector on.
 */
describe("the probe occlusion gate", () => {
	test("needs both launcher flags at exactly 1", () => {
		expect(probeOcclusionEnabled({ CRUST_TEST: "1", CRUST_STARTUP_PROBE_OCCLUSION: "1" })).toBe(
			true,
		);
	});

	test("a normal launch environment stays off", () => {
		expect(probeOcclusionEnabled({})).toBe(false);
		expect(probeOcclusionEnabled({ CRUST_TEST: "1" })).toBe(false);
		expect(probeOcclusionEnabled({ CRUST_STARTUP_PROBE_OCCLUSION: "1" })).toBe(false);
		expect(
			probeOcclusionEnabled({ CRUST_TEST: "true", CRUST_STARTUP_PROBE_OCCLUSION: "1" }),
		).toBe(false);
		expect(
			probeOcclusionEnabled({ CRUST_TEST: "1", CRUST_STARTUP_PROBE_OCCLUSION: "yes" }),
		).toBe(false);
	});
});
