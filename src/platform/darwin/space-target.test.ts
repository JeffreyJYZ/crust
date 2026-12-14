import { describe, expect, test } from "bun:test";
import { pickTarget, type Display } from "./space-target.ts";

/** Display A shows Space 1, display B shows Space 9, exactly the two-display shape that broke it. */
function twoDisplays(windowsOn: (space: number) => number = () => 0): Display[] {
	return [
		{ current: 1, spaces: [1, 2, 3] },
		{ current: 9, spaces: [9, 10, 11] },
	];
}

describe("pickTarget", () => {
	test("never chooses a Space any display is showing", () => {
		const chosen = pickTarget({ displays: twoDisplays(), windowsOn: () => 0 });
		expect("target" in chosen).toBe(true);
		if (!("target" in chosen)) return;
		expect([1, 9]).not.toContain(chosen.target);
		expect([2, 3, 10, 11]).toContain(chosen.target);
	});

	test("names every display's current Space so a refusal can be checked", () => {
		const chosen = pickTarget({ displays: twoDisplays(), windowsOn: () => 0 });
		if (!("target" in chosen)) throw new Error("expected a target");
		expect(chosen.visible).toEqual([1, 9]);
		expect(chosen.displays).toBe(2);
	});

	test("prefers a Space that holds no window", () => {
		// 2 holds three windows, 3 holds none: 3 is the honest pick even though 2 comes first.
		const chosen = pickTarget({
			displays: twoDisplays(),
			windowsOn: (space) => (space === 2 ? 3 : 0),
		});
		if (!("target" in chosen)) throw new Error("expected a target");
		expect(chosen.target).not.toBe(2);
		expect(chosen.windows).toBe(0);
		expect(chosen.fallback).toBe(false);
	});

	test("falls back to a populated Space rather than refusing, and says so", () => {
		const chosen = pickTarget({
			displays: twoDisplays(),
			windowsOn: (space) => (space === 3 ? 1 : 2),
		});
		if (!("target" in chosen)) throw new Error("expected a target");
		expect(chosen.fallback).toBe(true);
		expect([1, 9]).not.toContain(chosen.target);
	});

	test("refuses when every Space is shown by a display", () => {
		const chosen = pickTarget({
			displays: [
				{ current: 1, spaces: [1] },
				{ current: 9, spaces: [9] },
			],
			windowsOn: () => 0,
		});
		expect("refused" in chosen).toBe(true);
		if (!("refused" in chosen)) return;
		expect(chosen.refused).toContain("1, 9");
	});

	test("refuses on an empty or unreadable display list", () => {
		expect("refused" in pickTarget({ displays: [], windowsOn: () => 0 })).toBe(true);
		expect("refused" in pickTarget(undefined)).toBe(true);
	});

	test("the same rule holds with nine displays' worth of current Spaces", () => {
		const displays: Display[] = [
			{ current: 4, spaces: [4, 5] },
			{ current: 5, spaces: [4, 5, 6] },
			{ current: 6, spaces: [6, 7] },
		];
		const chosen = pickTarget({ displays, windowsOn: () => 0 });
		if (!("target" in chosen)) throw new Error("expected a target");
		expect([4, 5, 6]).not.toContain(chosen.target);
		expect(chosen.target).toBe(7);
	});
});
