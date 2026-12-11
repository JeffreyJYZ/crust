/**
 * Median and between-sweep spread per stack, size and variant, plus the one table and the per-size
 * verdict. A verdict is issued only when the two spreads do not overlap; overlapping bands are
 * reported as no winner, because a median difference inside the spread is not a difference.
 */
import type { Size, SweepSample } from "./sweep-sources.ts";

export interface SweepRow {
	stack: string;
	size: Size;
	variant: string;
	sweeps: number;
	frames: number | null;
	medianP50: number;
	spreadP50: number;
	medianP95: number;
	spreadP95: number;
	over16: number | null;
	over33: number | null;
	drawCalls: number | null;
	/** Earliest recorded run time among the samples behind this row. */
	firstAt: number | null;
}

const median = (values: readonly number[]): number | null => {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) return sorted[middle] ?? null;
	const a = sorted[middle - 1] ?? 0;
	const b = sorted[middle] ?? 0;
	return (a + b) / 2;
};

const spread = (values: readonly number[]): number =>
	values.length < 2 ? 0 : Math.max(...values) - Math.min(...values);

const sumOrNull = (values: readonly (number | null)[]): number | null => {
	if (values.some((value) => value === null)) return null;
	return values.reduce<number>((total, value) => total + (value ?? 0), 0);
};

/** Group the fresh samples and reduce each group to median + spread; nulls never become zeros. */
export function summarize(samples: readonly SweepSample[]): SweepRow[] {
	const groups = new Map<string, SweepSample[]>();
	for (const sample of samples) {
		const key = `${sample.stack}|${sample.size}|${sample.variant}`;
		const group = groups.get(key) ?? [];
		group.push(sample);
		groups.set(key, group);
	}
	const rows: SweepRow[] = [];
	for (const group of groups.values()) {
		const first = group[0];
		if (first === undefined) continue;
		const p50s = group.flatMap((s) => (s.p50 === null ? [] : [s.p50]));
		const p95s = group.flatMap((s) => (s.p95 === null ? [] : [s.p95]));
		const p50 = median(p50s);
		const p95 = median(p95s);
		if (p50 === null || p95 === null) continue;
		rows.push({
			stack: first.stack,
			size: first.size,
			variant: first.variant,
			sweeps: group.length,
			frames: sumOrNull(group.map((s) => s.frames)),
			medianP50: p50,
			spreadP50: spread(p50s),
			medianP95: p95,
			spreadP95: spread(p95s),
			over16: sumOrNull(group.map((s) => s.over16)),
			over33: sumOrNull(group.map((s) => s.over33)),
			drawCalls: first.drawCalls,
			firstAt: group.reduce<number | null>(
				(min, s) => (s.at === null ? min : min === null ? s.at : Math.min(min, s.at)),
				null,
			),
		});
	}
	const order = (row: SweepRow): string => `${row.size}|${row.variant}|${row.stack}`;
	return rows.sort((a, b) => order(a).localeCompare(order(b)));
}

const ms = (value: number): string => value.toFixed(2);
const cell = (value: number | null): string => (value === null ? "n/a" : String(value));

export function renderSweepTable(rows: readonly SweepRow[]): string[] {
	const head =
		"stack    size        variant    p50 med  p50 spread  p95 med  p95 spread  sweeps  frames  >16.7  >33  draws";
	const lines = [head];
	for (const row of rows) {
		lines.push(
			[
				row.stack.padEnd(8),
				row.size.padEnd(11),
				row.variant.padEnd(10),
				ms(row.medianP50).padStart(7),
				ms(row.spreadP50).padStart(11),
				ms(row.medianP95).padStart(8),
				ms(row.spreadP95).padStart(11),
				cell(row.sweeps).padStart(6),
				cell(row.frames).padStart(7),
				cell(row.over16).padStart(6),
				cell(row.over33).padStart(4),
				cell(row.drawCalls).padStart(6),
			].join(" "),
		);
	}
	return lines;
}

/** Per size and variant: a winner only when the two median +/- spread bands do not overlap. */
export function verdictLines(rows: readonly SweepRow[]): string[] {
	const lines: string[] = [];
	const pairs = new Map<string, SweepRow[]>();
	for (const row of rows) {
		const key = `${row.size}|${row.variant}`;
		const group = pairs.get(key) ?? [];
		group.push(row);
		pairs.set(key, group);
	}
	for (const [key, group] of pairs) {
		const [size, variant] = key.split("|");
		const webkit = group.find((row) => row.stack === "webkit");
		const metal = group.find((row) => row.stack === "metal");
		if (webkit === undefined || metal === undefined) {
			const missing = webkit === undefined ? "webkit" : "metal";
			lines.push(`${size} ${variant}: no post-fix median from ${missing}; not ranked`);
			continue;
		}
		const low = (row: SweepRow): number => row.medianP50 - row.spreadP50;
		const high = (row: SweepRow): number => row.medianP50 + row.spreadP50;
		const overlap = low(webkit) <= high(metal) && low(metal) <= high(webkit);
		if (overlap) {
			lines.push(
				`${size} ${variant}: spreads overlap (webkit ${ms(low(webkit))}-${ms(high(webkit))},` +
					` metal ${ms(low(metal))}-${ms(high(metal))} ms); no winner, the bands are not separable`,
			);
			continue;
		}
		const winner = webkit.medianP50 < metal.medianP50 ? webkit : metal;
		const loser = winner === webkit ? metal : webkit;
		const gap = (low(loser) - high(winner)).toFixed(2);
		lines.push(
			`${size} ${variant}: ${winner.stack} faster by ${gap} ms between the bands` +
				` (${winner.stack} ${ms(high(winner))} <= ${loser.stack} ${ms(low(loser))} ms)`,
		);
	}
	return lines.sort();
}
