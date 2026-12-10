// Statistics for a raw RGBA readback: mean per channel and how much of the frame is brighter than the
// background gradient. Proves the scene drew content before any timing is trusted. The 35 MiB raw
// frame lives in scratch, so only these numbers stay in the repo.
import { readFileSync } from "node:fs";

export type ReadbackStats = {
	pixels: number;
	meanR: number;
	meanG: number;
	meanB: number;
	fractionAbove20: number;
};

export function readbackStats(path: string): ReadbackStats {
	const buf = readFileSync(path);
	const px = buf.length / 4;
	let r = 0;
	let g = 0;
	let b = 0;
	let bright = 0;
	for (let i = 0; i < buf.length; i += 4) {
		const rr = buf[i] ?? 0;
		const gg = buf[i + 1] ?? 0;
		const bb = buf[i + 2] ?? 0;
		r += rr;
		g += gg;
		b += bb;
		if (rr + gg + bb > 60) bright++;
	}
	const round = (v: number) => Math.round(v * 100) / 100;
	return {
		pixels: px,
		meanR: round(r / px),
		meanG: round(g / px),
		meanB: round(b / px),
		fractionAbove20: round(bright / px),
	};
}

if (import.meta.main) {
	const path = process.argv[2] ?? "";
	console.log(JSON.stringify({ path, ...readbackStats(path) }));
}
