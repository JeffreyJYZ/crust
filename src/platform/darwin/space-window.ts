/**
 * The per-window half of `testing.space`: a freshly created probe window is sent to a Space no
 * display is showing, before the caller ever sees its handle.
 *
 * It runs here rather than inside `createNativeWindow` because the move needs the window's number,
 * which is only meaningful once the window exists, and because a failure must be a thrown error the
 * launch fails on, never a window left quietly on the human's Space.
 *
 * The rule is `chooseTarget` over `readDisplays`, the same pair the Space probe uses, so a probe and
 * a shipped app can never disagree about which Space is hidden. The probe's on-screen guard cannot
 * run before a move: a window that has just been ordered in is on a current Space until
 * `SLSMoveWindowsToManagedSpace` lands, so checking then would refuse every placement. What makes
 * the move safe instead is the rule itself, which never answers a Space any display shows.
 */

import { CrustError } from "@/bridge/errors";
import { slsNative, type SlsNative } from "@/cli/perf/sls-native.ts";
import { testingSpace } from "@/plugins/space-policy";
import { chooseTarget } from "./space-displays.ts";
import type { Target } from "./space-target.ts";

/** The one native send a placement makes, so a fake proves the path with no SkyLight. */
export type SpaceMove = (win: number, space: number) => boolean;

/** The reads a placement needs plus its move, so a test drives both without SkyLight. */
export interface SpacePorts {
	read: Pick<
		SlsNative,
		| "sls_display_count"
		| "sls_display_current_space"
		| "sls_display_space_count"
		| "sls_display_space_id"
		| "sls_space_window_count"
	>;
	move: SpaceMove;
}

/** The shipped ports: the SkyLight table, and the managed-space window move. */
export function nativePorts(): SpacePorts {
	const sls = slsNative();
	return {
		read: sls,
		move: (win, space) => Number(sls.sls_move_window(win, BigInt(space)) ?? 0) === 1,
	};
}

/**
 * Send `win` to its own Space when the config asked for one, and answer whether it moved. Absent is
 * today's behaviour, so this is a no-op for every app that never set the key. The shipped ports are
 * built only after that check: `nativePorts()` compiles the SkyLight unit on first call, and paying
 * that for every window of every app that never asked for a Space is pure startup cost.
 */
export function placeProbeWindow(win: number, ports?: SpacePorts): boolean {
	if (testingSpace() !== "own") return false;
	const target = placement(win, ports ?? nativePorts());
	console.log(`  space     window ${win} on Space ${target.target}, which no display shows`);
	return true;
}

/** The chosen Space or a thrown refusal, so the two failure shapes cannot drift apart. */
function placement(win: number, ports: SpacePorts): Target {
	const chosen = chooseTarget(ports.read);
	if ("refused" in chosen) {
		throw new CrustError(
			"not-implemented",
			`crust: testing.space "own" could not place this window: ${chosen.refused}`,
			{
				requires:
					"a display carrying a Space no display shows, and SLSMoveWindowsToManagedSpace",
			},
		);
	}
	if (!ports.move(win, chosen.target)) {
		throw new CrustError(
			"not-implemented",
			`crust: testing.space "own" could not move window ${win} to Space ${chosen.target}: SkyLight refused the move`,
			{ requires: "SLSMoveWindowsToManagedSpace" },
		);
	}
	return chosen;
}
