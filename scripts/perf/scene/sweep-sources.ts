/**
 * The post-fix sweep inputs. WebKit writes one JSON per sweep with rows but no surface field, so
 * the size comes from `window.backing`; Metal writes one results file whose `sweeps[]` hold the
 * same rows plus their own `at`. Both are reduced to the same `SweepSample`, and only the two
 * re-measured sizes are kept: the 9.2 MP pair is stale and is not compared.
 */
import { record } from "./fields.ts";
import type { Json } from "./schema.ts";

/** The sizes both lanes re-measured after the fixes. The 3600x2560 pair is excluded. */
export const SIZES = ["1800x1200", "2560x1664"] as const;
export type Size = (typeof SIZES)[number];

export interface SweepSample {
	stack: string;
	size: Size;
	variant: string;
	/** Recorded run time of the sweep that produced this sample. */
	at: number | null;
	p50: number | null;
	p95: number | null;
	frames: number | null;
	over16: number | null;
	over33: number | null;
	drawCalls: number | null;
}

const numOf = (source: Json, key: string): number | null => {
	const value = source[key];
	return typeof value === "number" && Number.isFinite(value) ? value : null;
};

const timeOf = (source: Json): number | null => {
	const value = source.at;
	if (typeof value !== "string") return null;
	const parsed = Date.parse(value);
	return Number.isFinite(parsed) ? parsed : null;
};

const asSize = (value: unknown): Size | null => {
	const text = typeof value === "string" ? value : null;
	return text !== null && (SIZES as readonly string[]).includes(text) ? (text as Size) : null;
};

/** WebKit's sweep sizes live on the window block; the rows carry no surface. */
const webkitSize = (json: Json): Size | null => {
	const backing = record(json.window).backing;
	if (!Array.isArray(backing)) return null;
	return asSize(`${String(backing[0])}x${String(backing[1])}`);
};

/** `batched` is the 2000-sprite row; the 500/1000/... ladder is a different row set. */
const variantOf = (row: Json): string | null => {
	if (row.kind === "unbatched") return "unbatched";
	if (row.kind === "batched" && row.count === 2000) return "batched";
	return null;
};

export function parseWebkitSweep(json: Json): SweepSample[] {
	const size = webkitSize(json);
	const at = timeOf(json);
	if (size === null) return [];
	const rows = Array.isArray(json.rows) ? json.rows.map(record) : [];
	const spec = record(record(json.spec).variants);
	return rows.flatMap((row) => {
		const variant = variantOf(row);
		if (variant === null) return [];
		return [
			{
				stack: "webkit",
				size,
				variant,
				at,
				p50: numOf(row, "costP50"),
				p95: numOf(row, "costP95"),
				frames: numOf(row, "frames"),
				over16: numOf(row, "over16"),
				over33: numOf(row, "over33"),
				drawCalls: numOf(record(spec[variant]), "drawCallsPerFrame"),
			},
		];
	});
}

/** Metal's rows sit inside `sweeps[]`; each row and each sweep can name the surface. */
export function parseMetalSweeps(results: Json): SweepSample[] {
	const sweeps = Array.isArray(results.sweeps) ? results.sweeps.map(record) : [];
	const samples: SweepSample[] = [];
	for (const sweep of sweeps) {
		const rows = Array.isArray(sweep.rows) ? sweep.rows.map(record) : [];
		for (const row of rows) {
			if (row.mode !== "cost") continue;
			if (row.row !== "batched" && row.row !== "unbatched") continue;
			const size = asSize(row.surface) ?? asSize(sweep.surface);
			if (size === null) continue;
			samples.push({
				stack: "metal",
				size,
				variant: String(row.row),
				at: timeOf(row),
				p50: numOf(row, "wallP50Ms"),
				p95: numOf(row, "wallP95Ms"),
				frames: numOf(row, "frames"),
				over16: numOf(row, "over16Ms"),
				over33: numOf(row, "over33Ms"),
				drawCalls: numOf(row, "drawCalls"),
			});
		}
	}
	return samples;
}
