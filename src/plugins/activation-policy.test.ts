import { beforeEach, describe, expect, test } from "bun:test";

import type { ActivateMode, TestingActivation } from "@/config";
import {
	activationRefused,
	demandActivation,
	launchActivateMode,
	resetActivationPolicy,
	resolveActivateMode,
	setActivationRaise,
	setTestingActivation,
	testingActivation,
} from "./activation-policy.ts";

const MODES: ActivateMode[] = ["always", "first", "never"];
const TESTING: TestingActivation[] = ["never", "on-demand", "inherit", "always"];

describe("testing.activation", () => {
	beforeEach(() => {
		resetActivationPolicy();
	});

	test("production truth table: app.activate decides and testing.activation is ignored", () => {
		for (const mode of MODES) {
			for (const testing of TESTING) {
				expect({
					mode,
					testing,
					launch: resolveActivateMode(mode, testing, false),
				}).toEqual({
					mode,
					testing,
					launch: mode,
				});
			}
		}
		expect(resolveActivateMode(undefined, "never", false)).toBeUndefined();
	});

	test("test-run truth table: testing.activation decides, and app.activate is ignored", () => {
		// `never` and `on-demand` both launch without activating, whatever `app.activate` says.
		for (const testing of ["never", "on-demand"] as const) {
			for (const mode of MODES) {
				expect({ mode, testing, launch: resolveActivateMode(mode, testing, true) }).toEqual(
					{
						mode,
						testing,
						launch: "never",
					},
				);
			}
		}
		// `inherit` is the one value that explicitly defers back to `app.activate`.
		for (const mode of MODES) {
			expect(resolveActivateMode(mode, "inherit", true)).toBe(mode);
		}
		// `always` forces activation even when `app.activate` is `never`, unlike `inherit`.
		for (const mode of MODES) {
			expect(resolveActivateMode(mode, "always", true)).toBe("always");
		}
	});

	test("always and inherit differ when app.activate is never", () => {
		expect(resolveActivateMode("never", "always", true)).toBe("always");
		expect(resolveActivateMode("never", "inherit", true)).toBe("never");
	});

	test("a test run defaults to on-demand, so app.activate never launches it", () => {
		expect(testingActivation()).toBe("on-demand");
		expect(launchActivateMode("never")).toBe("never");
		expect(launchActivateMode("always")).toBe("never");
		setTestingActivation(undefined);
		expect(testingActivation()).toBe("on-demand");
	});

	test("on-demand raises exactly once across every later accessibility read", () => {
		expect(activationRefused()).toBe(false);
		let raised = 0;
		setActivationRaise(() => raised++);
		demandActivation();
		demandActivation();
		demandActivation();
		expect(raised).toBe(1);
	});

	test("never refuses the read and never raises", () => {
		setTestingActivation("never");
		expect(activationRefused()).toBe(true);
		let raised = 0;
		setActivationRaise(() => raised++);
		demandActivation();
		expect(raised).toBe(0);
	});

	test("inherit is not on-demand: it never raises by itself", () => {
		setTestingActivation("inherit");
		let raised = 0;
		setActivationRaise(() => raised++);
		demandActivation();
		expect(raised).toBe(0);
	});

	test("on-demand with no raise installed is a no-op, not a crash", () => {
		expect(() => demandActivation()).not.toThrow();
	});

	test("reset returns a suite to the default and forgets the one demand", () => {
		let raised = 0;
		setActivationRaise(() => raised++);
		demandActivation();
		resetActivationPolicy();
		expect(testingActivation()).toBe("on-demand");
		setActivationRaise(() => raised++);
		demandActivation();
		expect(raised).toBe(2);
	});
});
