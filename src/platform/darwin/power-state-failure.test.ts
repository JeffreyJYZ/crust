/**
 * A power read that never reached IOKit must not be reported as wall power. `readState` is pure over
 * its native unit, so a fake unit simulates the shim's unavailable status without touching hardware.
 */

import { describe, expect, test } from "bun:test";
import { readState, type PowerUnit } from "@/platform/darwin/power.ts";

describe("darwin power state read failure", () => {
	test("an unavailable native status is not fabricated as AC power", () => {
		const unit = {
			symbols: {
				crust_power_state: () => 0,
				crust_power_reason: () => "IOKit did not answer the power sources",
			},
		} as unknown as PowerUnit;
		const state = readState(unit);
		expect(state.available).toBe(false);
		expect(state.reason).toBe("IOKit did not answer the power sources");
		expect(state.onAc).toBe(false);
		expect(state.batteryPercent).toBeNull();
		expect(state.lowPowerMode).toBe(false);
	});

	test("an answered read still reports wall power and its percentage", () => {
		const unit = {
			symbols: {
				crust_power_state: () => 1,
			},
		} as unknown as PowerUnit;
		const out = { values: new Float64Array([1, 75, 0]), address: 0 };
		const state = readState(unit, out);
		expect(state).toEqual({
			onAc: true,
			batteryPercent: 75,
			lowPowerMode: false,
		});
	});
});
