/**
 * The guards a visible run needs before any window exists: an exclusive lock so two lanes can never
 * hold a visible probe at once, a free-spot search from the on-screen window list, and the front-app
 * restore. Nothing here creates or orders a window.
 */
import { closeSync, openSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { displayBounds, visibleFraction } from "./occlusion.ts";

export const LOCK = resolve(tmpdir(), "crust-visible.lock");

export interface Spot {
	x: number;
	y: number;
}

export interface ChosenSpot {
	spot: Spot;
	fraction: number;
}

export function takeLock(): boolean {
	try {
		const fd = openSync(LOCK, "wx");
		writeSync(fd, `${process.pid}\n`);
		closeSync(fd);
		return true;
	} catch {
		return false;
	}
}

export function releaseLock(): void {
	try {
		unlinkSync(LOCK);
	} catch {
		// Already gone.
	}
}

/** Best of five fixed candidates on the main display; never ordered front to make room. */
export function chooseSpot(
	width: number,
	height: number,
): ChosenSpot | null {
	const display = displayBounds();
	if (display === null) return null;
	const candidates: Spot[] = [
		{ x: display.x + 120, y: display.y + 120 },
		{ x: display.x + display.width - width - 160, y: display.y + 120 },
		{ x: display.x + 120, y: display.y + display.height - height - 120 },
		{
			x: display.x + Math.round((display.width - width) / 2),
			y: display.y + Math.round((display.height - height) / 2),
		},
		{
			x: display.x + display.width - width - 160,
			y: display.y + display.height - height - 120,
		},
	];
	let best: ChosenSpot | null = null;
	for (const spot of candidates) {
		const fraction = visibleFraction(spot.x, spot.y, width, height);
		if (best === null || fraction > best.fraction) best = { spot, fraction };
	}
	return best;
}

/** Bring back the app that was frontmost before the run; the visible window never activated. */
export function restoreFront(app: string): void {
	if (app === "" || app.startsWith("unavailable")) return;
	Bun.spawnSync({
		cmd: ["osascript", "-e", `tell application "${app}" to activate`],
		stdout: "pipe",
		stderr: "pipe",
	});
}
