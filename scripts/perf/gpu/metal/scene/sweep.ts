// Aggregation for repeated sweeps: median and spread of a metric across sweeps, so between-sweep
// noise is printed rather than hidden behind one average.
export type Sample = Record<string, unknown>;

export const num = (row: Sample | undefined, key: string): number => {
	const value = Number(row?.[key]);
	return Number.isFinite(value) ? value : Number.NaN;
};

export const median = (values: number[]): number => {
	const sorted = values
		.filter((v) => Number.isFinite(v))
		.sort((a, b) => a - b);
	if (sorted.length === 0) return Number.NaN;
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? (sorted[mid] ?? Number.NaN)
		: ((sorted[mid - 1] ?? Number.NaN) + (sorted[mid] ?? Number.NaN)) / 2;
};

export const spread = (values: number[]): number => {
	const ok = values.filter((v) => Number.isFinite(v));
	if (ok.length < 2) return 0;
	return Math.max(...ok) - Math.min(...ok);
};

export type RowSummary = {
	size: string;
	row: string;
	sweeps: number;
	p50: number[];
	medianP50: number;
	spreadP50: number;
	p95: number[];
	medianP95: number;
	over16: number[];
	impliedFps: number[];
	medianFps: number;
};

/// One summary per (size, row) across however many sweeps measured it.
export function summarise(rows: Sample[]): RowSummary[] {
	const keys = new Map<string, Sample[]>();
	for (const row of rows) {
		if (row.mode !== "cost") continue;
		const key = `${row.surface}|${row.row}`;
		const list = keys.get(key) ?? [];
		list.push(row);
		keys.set(key, list);
	}
	const out: RowSummary[] = [];
	for (const [key, list] of keys) {
		const [size, row] = key.split("|");
		const p50 = list.map((r) => num(r, "wallP50Ms"));
		const p95 = list.map((r) => num(r, "wallP95Ms"));
		out.push({
			size: size ?? "",
			row: row ?? "",
			sweeps: list.length,
			p50,
			medianP50: median(p50),
			spreadP50: spread(p50),
			p95,
			medianP95: median(p95),
			over16: list.map((r) => num(r, "over16Ms")),
			impliedFps: list.map((r) => num(r, "impliedFps")),
			medianFps: median(list.map((r) => num(r, "impliedFps"))),
		});
	}
	return out;
}

const pad = (value: number, width = 7, digits = 3): string =>
	Number.isFinite(value)
		? value.toFixed(digits).padStart(width)
		: "n/a".padStart(width);

export function describe(summaries: RowSummary[]): void {
	for (const size of [...new Set(summaries.map((s) => s.size))]) {
		console.log(`\nsurface ${size}`);
		for (const s of summaries.filter((x) => x.size === size)) {
			console.log(
				`  ${s.row.padEnd(13)} ` +
					s.p50.map((v) => pad(v)).join(" | ") +
					`  median ${pad(s.medianP50)}  spread ${pad(s.spreadP50)}` +
					`  p95 ${pad(s.medianP95)}  ${s.medianFps.toFixed(0)} fps` +
					`  over16 ${s.over16.join("/")}`,
			);
		}
	}
}
