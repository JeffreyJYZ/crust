/**
 * Row shapes and printing for the WebKit scene probe. The page owns the samples and the
 * percentiles; this file adds the CPU-per-second readings the harness takes around each run and
 * formats one line per row. Nothing here launches or samples anything.
 */

export type Kind = "clear" | "quad" | "batched" | "unbatched";

export interface PageRow {
	kind: Kind;
	count: number;
	frames: number;
	encP50: number | null;
	encP95: number | null;
	finP50: number | null;
	readP50: number | null;
	costP50: number | null;
	costP95: number | null;
	costP99: number | null;
	costMax: number | null;
	over16: number;
	over33: number;
	fps: number | null;
	budgetMs: number;
	visibility: string;
	hdr: string;
	backing: number[];
}

export interface Row extends PageRow {
	webCpu: number | null;
	gpuCpu: number | null;
	elapsedMs: number;
}

export interface RoundLoad {
	before: { load: number; bun: number };
	after: { load: number; bun: number };
	contaminated: boolean;
}

export const fmt = (value: number | null, digits = 2): string =>
	value === null ? "n/a" : value.toFixed(digits);

export function cpuPerSecond(
	before: { userMs: number; sysMs: number } | undefined,
	after: { userMs: number; sysMs: number } | undefined,
	seconds: number,
): number | null {
	if (before === undefined || after === undefined || seconds <= 0) return null;
	return (after.userMs + after.sysMs - (before.userMs + before.sysMs)) / 1000 / seconds;
}

export const label = (row: { kind: string; count: number }): string =>
	row.kind === "batched" || row.kind === "unbatched"
		? `${row.kind}-${row.count}`
		: row.kind;

export function printRow(row: Row): void {
	console.log(
		`scene ${label(row).padEnd(15)} n ${String(row.frames).padStart(4)} ` +
			`cost ${fmt(row.costP50).padStart(6)}/${fmt(row.costP95).padStart(6)} ms ` +
			`p99 ${fmt(row.costP99).padStart(6)} max ${fmt(row.costMax).padStart(6)} ` +
			`>16.7 ${String(row.over16).padStart(3)} >33 ${String(row.over33).padStart(3)} ` +
			`fps ${fmt(row.fps, 0).padStart(4)} ` +
			`enc ${fmt(row.encP50)} fin ${fmt(row.finP50)} read ${fmt(row.readP50)} ` +
			`web ${fmt(row.webCpu, 3)} gpu ${fmt(row.gpuCpu, 3)}`,
	);
}
