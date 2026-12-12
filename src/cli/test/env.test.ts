/**
 * The env overlay and the effective policies, pinned pure: no process, no
 * config file, no platform probe beyond the argument handed in.
 */
import { describe, expect, test } from "bun:test";
import { effectiveTestPolicies, testRuntimeEnv } from "./deps.ts";

describe("crust test env overlay", () => {
	test("the env overlay sets all three variables and preserves the rest", () => {
		const overlay = testRuntimeEnv({
			PATH: "/usr/bin",
			FOO: "bar",
			CRUST_TEST: "0",
			CRUST_TESTING_ACTIVATION: "always",
			CRUST_TESTING_SPACE: "garbage",
			EMPTY: undefined,
		});
		expect(overlay.CRUST_TEST).toBe("1");
		expect(overlay.CRUST_TESTING_ACTIVATION).toBe("never");
		expect(overlay.CRUST_TESTING_SPACE).toBe("own");
		expect(overlay.PATH).toBe("/usr/bin");
		expect(overlay.FOO).toBe("bar");
		expect("EMPTY" in overlay).toBe(false);
	});

	test("effective policies: always is the one opt-in, everything else never; space is own only on darwin", () => {
		expect(effectiveTestPolicies(undefined, "darwin")).toEqual({
			activation: "never",
			space: "own",
		});
		expect(effectiveTestPolicies({ activation: "inherit" }, "darwin")).toEqual({
			activation: "never",
			space: "own",
		});
		expect(effectiveTestPolicies({ activation: "on-demand" }, "darwin").activation).toBe(
			"never",
		);
		expect(effectiveTestPolicies({ activation: "always" }, "darwin")).toEqual({
			activation: "always",
			space: "own",
		});
		expect(effectiveTestPolicies(undefined, "linux")).toEqual({
			activation: "never",
			space: "current",
		});
		// Config `"own"` stands on any platform; the launch then refuses there by name rather than
		// silently landing on the human's Space.
		expect(effectiveTestPolicies({ space: "own" }, "linux").space).toBe("own");
		expect(effectiveTestPolicies(undefined, "darwin").space).toBe("own");
	});
});
