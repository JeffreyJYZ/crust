/** The first-show probe's page colours and the pixel summary its capture is judged by. */
import { readFileSync } from "node:fs";

/** The page: a solid background, one contrasting block, and a rAF that marks it painted. */
export const FIRST_SHOW_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<title>crust first show</title>
<style>html,body{margin:0;height:100%;background:#1e8cbe}
main{position:absolute;left:20px;top:20px;width:120px;height:80px;background:#f2e8d5}</style>
</head><body><main></main><script>
requestAnimationFrame(function () { document.title = "DONE"; });
</script></body></html>`;

/** Page background and block colour, the two values a real capture must contain. */
export const PAGE_BG = [30, 140, 190] as const;
export const BLOCK = [242, 232, 213] as const;

export interface PixelSummary {
	width: number;
	height: number;
	/** Exact RGBA of the middle pixel, hex. */
	centre: string;
	/** The largest colour buckets, hex and share of all pixels. */
	colours: Array<{ hex: string; share: number }>;
	distinct: number;
	transparent: number;
	/** Whether each expected page colour appears at all. */
	expected: { page: boolean; block: boolean };
}

const hex = (r: number, g: number, b: number): string =>
	`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

const near = (r: number, g: number, b: number, want: readonly number[]): boolean =>
	Math.abs(r - (want[0] ?? 0)) <= 16 &&
	Math.abs(g - (want[1] ?? 0)) <= 16 &&
	Math.abs(b - (want[2] ?? 0)) <= 16;

/**
 * Read one "W H\n" plus RGBA capture written by first_show_capture and report real colours.
 * Quantised to five bits per channel for the buckets.
 */
export function summarizeRaw(path: string): PixelSummary | undefined {
	const buf = readFileSync(path);
	const newline = buf.indexOf(10);
	if (newline < 0) return undefined;
	const header = buf.subarray(0, newline).toString().split(" ");
	const width = Number(header[0]);
	const height = Number(header[1]);
	if (!(width > 0) || !(height > 0)) return undefined;
	const data = buf.subarray(newline + 1);
	const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
	let transparent = 0;
	let page = false;
	let block = false;
	for (let i = 0; i + 3 < data.length; i += 4) {
		const r = data[i] ?? 0;
		const g = data[i + 1] ?? 0;
		const b = data[i + 2] ?? 0;
		const a = data[i + 3] ?? 0;
		if (a === 0) {
			transparent++;
			continue;
		}
		if (near(r, g, b, PAGE_BG)) page = true;
		if (near(r, g, b, BLOCK)) block = true;
		const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
		const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
		bucket.n++;
		bucket.r += r;
		bucket.g += g;
		bucket.b += b;
		buckets.set(key, bucket);
	}
	const total = width * height;
	const colours = [...buckets.values()]
		.sort((a, b) => b.n - a.n)
		.slice(0, 6)
		.map((bucket) => ({
			hex: hex(
				Math.round(bucket.r / bucket.n),
				Math.round(bucket.g / bucket.n),
				Math.round(bucket.b / bucket.n),
			),
			share: Math.round((bucket.n / total) * 1000) / 10,
		}));
	const centreAt = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
	return {
		width,
		height,
		centre: hex(data[centreAt] ?? 0, data[centreAt + 1] ?? 0, data[centreAt + 2] ?? 0),
		colours,
		distinct: buckets.size,
		transparent: Math.round((transparent / total) * 1000) / 10,
		expected: { page, block },
	};
}
