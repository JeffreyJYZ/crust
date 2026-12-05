/**
 * The settle and row-shape half of the Space probe, split out so both files stay under the 200-line
 * cap. Nothing here sends anything to SkyLight; the probe owns the move and the cleanup.
 */

import { perfNative } from "@/cli/perf/perf-native.ts";
import type { Shot } from "./capture-fullscreen/shot.ts";

export const PAINT_TIMEOUT_MS = 4000;

/** The picture half of a capture, named once so every row carries the same keys. */
export interface Facts {
	answer: string;
	picture: string;
	width: number;
	height: number;
	colours: number;
}

export function facts(shot: Shot): Facts {
	return {
		answer: shot.answer,
		picture: shot.picture,
		width: shot.width,
		height: shot.height,
		colours: shot.measured?.colours ?? 0,
	};
}

/** Let the page report paint, then wait for the occlusion read to stop changing. */
export async function settle(win: number, painted: () => boolean): Promise<void> {
	const native = perfNative();
	const deadline = Date.now() + PAINT_TIMEOUT_MS;
	while (!painted() && Date.now() < deadline) await Bun.sleep(10);
	const quiet = Date.now() + 1500;
	let last = "";
	let stable = 0;
	while (Date.now() < quiet) {
		const signature = `${Number(native.perf_occlusion_state(win))}`;
		if (signature === last) {
			stable += 1;
			if (stable >= 2) break;
		} else {
			last = signature;
			stable = 0;
		}
		await Bun.sleep(20);
	}
}
