/**
 * `crust:power` proofs. The C unit is compiled and its read-only calls are exercised for real  - 
 * battery state and idle time touch no assertion and no dialog, while the assertion pair is proven
 * with a fake, because creating a real one on someone's laptop to watch it release is not a test.
 * The leak rule is the point: `sleepPrevent` then `sleepAllow` must leave nothing held, and a second
 * release must say so instead of erroring. The assertion pair lives in `power-sleep.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import {
	darwinPowerAdapter,
	heldAssertion,
	POWER_SYMBOL_NAMES,
	powerUnit,
	powerUnitStatus,
} from "@/platform/darwin/power.ts";
import { isNotImplemented } from "@/plugins/define.ts";
import { createPowerPlugin, POWER_COMMANDS, powerPlugin } from "@/plugins/power.ts";
import { fake } from "./power-fake-suite.ts";

describe("power.c", () => {
	test("compiles through cc(), links IOKit and CoreGraphics, exports the declared symbols", () => {
		const compiled = powerUnit();
		expect(Number(compiled.symbols.crust_power_abi())).toBe(1);
		expect(powerUnitStatus()).toEqual({
			available: true,
			reason: "compiled",
		});
		for (const name of POWER_SYMBOL_NAMES) {
			expect(typeof (compiled.symbols as unknown as Record<string, unknown>)[name]).toBe(
				"function",
			);
		}
		expect(Object.keys(compiled.symbols).sort()).toEqual([...POWER_SYMBOL_NAMES].sort());
	});

	test("the unit holds no assertion, and releasing nothing is not an error", () => {
		const compiled = powerUnit();
		expect(heldAssertion()).toBe(0);
		expect(Number(compiled.symbols.crust_power_allow_sleep())).toBe(0);
		expect(String(compiled.symbols.crust_power_reason())).toContain("no assertion is held");
		expect(heldAssertion()).toBe(0);
	});

	test("a real read answers wall power, a percentage in range and a boolean low-power flag", () => {
		const state = darwinPowerAdapter().state();
		expect(typeof state.onAc).toBe("boolean");
		expect(
			state.batteryPercent === null ||
				(state.batteryPercent >= 0 && state.batteryPercent <= 100),
		).toBe(true);
		expect(typeof state.lowPowerMode).toBe("boolean");
		// No assertion is created by a read.
		expect(heldAssertion()).toBe(0);
	});

	test("idle time is a finite, non-negative number of seconds", () => {
		const seconds = darwinPowerAdapter().idleSeconds();
		expect(Number.isFinite(seconds)).toBe(true);
		expect(seconds).toBeGreaterThanOrEqual(0);
	});
});

describe("power plugin shape", () => {
	test("is named power and declares exactly the commands POWER_COMMANDS lists", () => {
		const plugin = createPowerPlugin(fake().adapter);
		expect(plugin.name).toBe("power");
		expect(Object.keys(plugin.commands).sort()).toEqual([...POWER_COMMANDS].sort());
		expect(Object.isFrozen(plugin)).toBe(true);
	});

	test("the default export is the adapter-less one", () => {
		expect(powerPlugin.name).toBe("power");
		expect(Object.keys(powerPlugin.commands).sort()).toEqual([...POWER_COMMANDS].sort());
	});
});

describe("power commands with an adapter", () => {
	test("state and idleSeconds relay the adapter's own answer", async () => {
		const plugin = createPowerPlugin(fake().adapter);
		expect(await plugin.commands.state()).toEqual({
			ok: true,
			onAc: true,
			batteryPercent: 87,
			lowPowerMode: false,
		});
		expect(await plugin.commands.idleSeconds()).toEqual({
			ok: true,
			seconds: 12.5,
		});
	});
});

describe("power refusals", () => {
	test("an absent adapter is not-implemented, naming IOKit for the pull commands", async () => {
		for (const command of ["state", "idleSeconds", "sleepPrevent", "sleepAllow"] as const) {
			const answer = await (powerPlugin.commands[command] as () => Promise<unknown>)();
			expect(isNotImplemented(answer)).toBe(true);
			expect(answer).toMatchObject({
				requires: "IOPSCopyPowerSourcesInfo",
			});
		}
	});

	test("the real adapter releases nothing when nothing is held", () => {
		expect(darwinPowerAdapter().allowSleep()).toEqual({
			ok: true,
			released: false,
			reason: "no assertion is held",
		});
		expect(heldAssertion()).toBe(0);
	});
});
