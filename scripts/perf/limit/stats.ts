/**
 * Row shapes and the summary maths for the limit probe. The page reports per-frame phases; this
 * file adds the harness-side fields, interpolates a crossing point per axis, and prints one line per
 * config. Nothing here launches or samples anything.
 */

export type Axis = "null" | "geometry" | "fill" | "calls" | "canvas2d";

export interface PageRow {
	id: string;
	axis: Axis;
	value: number;
	frames: number;
	elapsedMs: number;
	encP50: number | null;
	encP95: number | null;
	finP50: number | null;
	finP95: number | null;
	readP50: number | null;
	readP95: number | null;
	costP50: number | null;
	costP95: number | null;
	costMax: number | null;
	fps: number | null;
	visibility: string;
	viewport: number[];
	dpr: number;
	backing: number[];
}

export interface Row extends PageRow {
	round: number;
	webCpu: number | null;
	gpuCpu: number | null;
	cpuWindows: number;
}

export interface RoundLoad {
	round: number;
	before: { load: number; bun: number; pids: number };
	after: { load: number; bun: number; pids: number };
}

/** The frame budget a 60 Hz window allows, and the threshold the crossing is measured against. */
export const BUDGET_MS = 16.7;

export function median(values: number[]): number | null {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1
		? (sorted[mid] as number)
		: ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

export const fmt = (value: number | null, digits = 2): string =>
	value === null ? "n/a" : value.toFixed(digits);

/** Per-axis median across rounds, keyed by value. */
export function axisCurve(
	rows: Row[],
	axis: Axis,
): { value: number; cost: number }[] {
	const values = [
		...new Set(rows.filter((r) => r.axis === axis).map((r) => r.value)),
	];
	const curve: { value: number; cost: number }[] = [];
	for (const value of values.sort((a, b) => a - b)) {
		const costs = rows
			.filter((r) => r.axis === axis && r.value === value)
			.map((r) => r.costP50)
			.filter((cost): cost is number => typeof cost === "number");
		const cost = median(costs);
		if (cost !== null) curve.push({ value, cost });
	}
	return curve;
}

/**
 * First value above the budget, linearly interpolated in log(value) between the last point under it
 * and the first point over it. `null` when no measured value crosses, which is itself a finding.
 */
export function crossing(
	curve: { value: number; cost: number }[],
	budget = BUDGET_MS,
): number | null {
	for (let i = 1; i < curve.length; i += 1) {
		const below = curve[i - 1] as { value: number; cost: number };
		const above = curve[i] as { value: number; cost: number };
		if (above.cost <= budget) continue;
		if (below.cost > budget) return below.value;
		const span = above.cost - below.cost;
		const t = span <= 0 ? 1 : (budget - below.cost) / span;
		const lb = Math.log(below.value);
		const la = Math.log(above.value);
		return Math.round(Math.exp(lb + (la - lb) * t));
	}
	return null;
}

export function printRow(row: Row): void {
	console.log(
		`limit r${row.round} ${row.id.padEnd(14)} frames ${String(row.frames).padStart(4)} ` +
			`cost ${fmt(row.costP50)}/${fmt(row.costP95)} ms fps ${fmt(row.fps, 0)} ` +
			`enc ${fmt(row.encP50)} fin ${fmt(row.finP50)} read ${fmt(row.readP50)} ` +
			`web ${fmt(row.webCpu, 3)} gpu ${fmt(row.gpuCpu, 3)} cpu/s`,
	);
}
