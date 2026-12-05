import { describe, expect, test } from "bun:test";
import { chooseTarget, readDisplays } from "../scripts/space-displays.ts";
import { guardHidden, guardOnScreen } from "../scripts/space-guard.ts";
import type { SlsNative } from "../src/cli/perf/sls-native.ts";

/**
 * A fake SkyLight: two displays, A showing Space 1 and B showing Space 9, each carrying its own
 * Spaces. Every read is a plain number, so nothing launches and no window exists.
 */
function fakeSls(windowsOn: (space: number) => number = () => 0): SlsNative {
	const spaces = [[1, 2, 3], [9, 10, 11]];
	const current = [1, 9];
	return {
		sls_available: () => 1,
		sls_display_count: () => spaces.length,
		sls_display_current_space: (i) => BigInt(current[i] ?? 0),
		sls_display_space_count: (i) => (spaces[i] ?? []).length,
		sls_display_space_id: (d, s) => BigInt((spaces[d] ?? [])[s] ?? -1),
		sls_space_in_use: (space) => (current.some((id) => BigInt(id) === space) ? 1 : 0),
		sls_window_space: () => 0n,
		sls_move_window: () => 0,
		sls_cg_listed: () => 0,
		sls_cg_listed_on_screen: () => 0,
		sls_space_window_count: (space) => windowsOn(Number(space)),
	};
}

describe("readDisplays", () => {
	test("reads each display's own current Space and Spaces, not one machine value", () => {
		const displays = readDisplays(fakeSls());
		expect(displays).toEqual([
			{ current: 1, spaces: [1, 2, 3] },
			{ current: 9, spaces: [9, 10, 11] },
		]);
	});
});

describe("chooseTarget", () => {
	test("never picks 1 or 9, the Spaces the two displays are showing", () => {
		const chosen = chooseTarget(fakeSls());
		if (!("target" in chosen)) throw new Error("expected a target");
		expect([1, 9]).not.toContain(chosen.target);
		expect(chosen.visible).toEqual([1, 9]);
	});

	test("prefers a Space holding no windows", () => {
		const chosen = chooseTarget(fakeSls((space) => (space === 2 ? 4 : 0)));
		if (!("target" in chosen)) throw new Error("expected a target");
		expect(chosen.target).not.toBe(2);
		expect(chosen.fallback).toBe(false);
	});
});

describe("guardOnScreen", () => {
	test("aborts with a named reason when the fake window is listed on screen", () => {
		const answer = guardOnScreen(1);
		expect(answer.ok).toBe(false);
		expect(answer.refused).toContain("optionOnScreenOnly");
	});

	test("aborts when the listing could not be read, because that proves nothing", () => {
		const answer = guardOnScreen(-1);
		expect(answer.ok).toBe(false);
		expect(answer.refused).toContain("could not be read");
	});

	test("passes only on a definite zero", () => {
		expect(guardOnScreen(0)).toEqual({ ok: true });
	});
});

describe("guardHidden", () => {
	test("refuses a Space some display is showing", () => {
		const answer = guardHidden(1, 9);
		expect(answer.ok).toBe(false);
		expect(answer.refused).toContain("Space 9");
	});

	test("refuses an unreadable answer", () => {
		expect(guardHidden(-1, 3).ok).toBe(false);
	});

	test("passes when no display shows the Space", () => {
		expect(guardHidden(0, 3)).toEqual({ ok: true });
	});
});
