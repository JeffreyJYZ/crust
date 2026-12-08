import { describe, expect, test } from "bun:test";
import { ARMS } from "./startup-bare-arms.ts";
import { BARE_ARM, LEGACY_BARE_ARM } from "./startup-budget-arms.ts";

/** The two floors differ by exactly the launch finish, so their timings subtract. */
describe("the floor arms", () => {
	test("the honest floor is the launch-finishing arm", () => {
		expect(BARE_ARM).toBe("bare-launch");
		expect((ARMS[BARE_ARM]?.flags ?? 0) & 32).toBe(32);
	});

	test("the legacy floor is still runnable and skips the launch", () => {
		expect(ARMS[LEGACY_BARE_ARM]).toBeDefined();
		expect((ARMS[LEGACY_BARE_ARM]?.flags ?? 0) & 32).toBe(0);
	});

	test("both floors load the same page the same way", () => {
		expect(ARMS[BARE_ARM]?.load).toBe(ARMS[LEGACY_BARE_ARM]?.load);
		expect(ARMS[BARE_ARM]?.bridge).toBe(ARMS[LEGACY_BARE_ARM]?.bridge);
	});
});
