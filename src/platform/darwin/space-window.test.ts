/**
 * `placeProbeWindow` is the per-window half: absent means today's behaviour, a placement the reads
 * cannot support throws a named refusal instead of leaving the window on the human's Space, and the
 * move is attempted exactly once with a Space no display shows. Every case drives fake ports, never
 * SkyLight and never a window, so no app launches and nothing appears on the desktop.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { CrustError } from "@/bridge/errors";
import { nativePorts, placeProbeWindow, type SpacePorts } from "@/platform/darwin/space-window.ts";
import { resetSpacePolicy, setTestingSpace } from "@/plugins/space-policy.ts";

afterEach(() => resetSpacePolicy());

/** Two displays showing two Spaces at once: the shape that made a machine-wide id wrong. */
function ports(
	moves: { win: number; space: number }[] = [],
	windowsOn: (space: number) => number = () => 0,
): SpacePorts {
	return {
		read: {
			sls_display_count: () => 2,
			sls_display_current_space: (index) => BigInt(index === 0 ? 2698 : 2781),
			sls_display_space_count: (index) => (index === 0 ? 2 : 2),
			sls_display_space_id: (display, at) => BigInt(DISPLAYS[display]?.[at] ?? -1),
			sls_space_window_count: (space) => windowsOn(Number(space)),
		},
		move: (win, space) => {
			moves.push({ win, space });
			return true;
		},
	};
}

const DISPLAYS = [
	[2698, 2314],
	[2781, 2777],
];

describe("placing one probe window", () => {
	test("does nothing at all without testing.space, and sends no move", () => {
		const moves: { win: number; space: number }[] = [];
		expect(placeProbeWindow(1, ports(moves))).toBe(false);
		expect(moves).toEqual([]);
	});

	test("moves once, to a Space no display shows", () => {
		setTestingSpace("own");
		const moves: { win: number; space: number }[] = [];
		expect(placeProbeWindow(42, ports(moves))).toBe(true);
		expect(moves.length).toBe(1);
		expect(moves[0]?.win).toBe(42);
		// Both displays' current Spaces, 2698 and 2781, are excluded by the rule itself.
		expect([2698, 2781]).not.toContain(moves[0]?.space);
	});

	test("a Space no display shows is preferred even when another holds windows", () => {
		setTestingSpace("own");
		const moves: { win: number; space: number }[] = [];
		placeProbeWindow(
			1,
			ports(moves, (space) => (space === 2314 ? 2 : 0)),
		);
		expect(moves[0]?.space).toBe(2777);
	});

	test("every Space shown means the launch fails, never a window on a visible Space", () => {
		setTestingSpace("own");
		const moves: { win: number; space: number }[] = [];
		const visible: SpacePorts = {
			...ports(moves),
			read: {
				...ports(moves).read,
				sls_display_space_count: () => 1,
			},
		};
		expect(() => placeProbeWindow(1, visible)).toThrow(/testing\.space/);
		expect(moves).toEqual([]);
	});

	test("a refused move throws, naming the key and the call", () => {
		setTestingSpace("own");
		const refusing: SpacePorts = { ...ports(), move: () => false };
		try {
			placeProbeWindow(7, refusing);
			throw new Error("expected a CrustError");
		} catch (error) {
			expect(error).toBeInstanceOf(CrustError);
			const refusal = error as CrustError;
			expect(refusal.code).toBe("not-implemented");
			expect(refusal.message).toContain("testing.space");
			expect(refusal.message).toContain("SkyLight refused the move");
			expect(refusal.requires).toContain("SLSMoveWindowsToManagedSpace");
		}
	});

	test("the refusal for an unreadable display list names the key too", () => {
		setTestingSpace("own");
		const blind: SpacePorts = {
			...ports(),
			read: { ...ports().read, sls_display_count: () => 0 },
		};
		expect(() => placeProbeWindow(1, blind)).toThrow(/testing\.space/);
	});
});

describe("the shipped ports", () => {
	test("resolve only once a placement is asked for, so a launch touches no SkyLight", () => {
		// They used to be the default argument, which compiles the SkyLight unit on every window
		// create even when testing.space is unset. Resolving them in the body keeps the shipped
		// path real (a placement still builds them) and out of the startup path.
		expect(nativePorts.length).toBe(0);
		expect(placeProbeWindow.length).toBeLessThanOrEqual(2);
		expect(placeProbeWindow(1)).toBe(false);
	});
});
