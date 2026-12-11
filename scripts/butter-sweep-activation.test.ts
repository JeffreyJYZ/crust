/**
 * The Butter sweep's activation gate, proven without launching or touching the screen: activation is
 * opt-in, exactly `CRUST_SWEEP_ACTIVATE=1`, because an activating run raises two windows per sweep
 * and two focus thefts on the owner's screen is enough to ask. The live sweep passes the flag into
 * its child explicitly when that run proves the activating path; the AX row skips by name otherwise.
 */
import { expect, test } from "bun:test";

import { AX_NEEDS_ACTIVATION, sweepActivates } from "./butter-sweep-helpers.ts";

test("activation is opt-in: only CRUST_SWEEP_ACTIVATE=1 activates", () => {
	expect(sweepActivates({})).toBe(false);
	expect(sweepActivates({ CRUST_SWEEP_ACTIVATE: "1" })).toBe(true);
	expect(sweepActivates({ CRUST_SWEEP_ACTIVATE: "0" })).toBe(false);
	expect(sweepActivates({ CRUST_SWEEP_ACTIVATE: "true" })).toBe(false);
});

test("the AX row's skip names the opt-in flag and is not a capability gap", () => {
	expect(AX_NEEDS_ACTIVATION).toContain("CRUST_SWEEP_ACTIVATE=1");
	expect(AX_NEEDS_ACTIVATION.length).toBeGreaterThan(40);
	expect(/not.implemented/i.test(AX_NEEDS_ACTIVATION)).toBe(false);
});
