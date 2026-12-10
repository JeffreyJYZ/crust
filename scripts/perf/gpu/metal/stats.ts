// Stage arithmetic for the Metal first-frame rows: percentiles and per-row summaries.
import { $ } from "bun";

export type Sample = {
	row: string;
	execToMainMs: number;
	mainToQueueMs?: number;
	mainToWindowMs?: number;
	mainToDrawableMs?: number;
	mainToPresentMs?: number;
	encodeMs?: number;
	commitToScheduledMs?: number;
	drawableWaitMs?: number;
	execToPresentMs?: number;
	wallMs: number;
	libraryMs?: number;
	pipelineStateMs?: number;
	surface?: string;
	error?: string;
	load: number;
};

export type Span = { p50: number | undefined; p95: number | undefined };

export const STAGES: Array<keyof Sample> = [
	"mainToQueueMs",
	"mainToWindowMs",
	"mainToDrawableMs",
	"drawableWaitMs",
	"encodeMs",
	"commitToScheduledMs",
	"libraryMs",
	"pipelineStateMs",
];

export type Summary = {
	launches: number;
	failures: number;
	execToMain: Span;
	mainToPresent: Span | null;
	execToPresent: Span | null;
	wall: Span;
	surfaces: string[];
	libraryMs: Span | null;
	pipelineStateMs: Span | null;
	stages: Record<string, Span | null>;
};

/** One-minute load average from `sysctl -n vm.loadavg`. */
export async function load(): Promise<number> {
	const text = await $`sysctl -n vm.loadavg`.text();
	const match = text.match(/\{ ([\d.]+) ([\d.]+) ([\d.]+) \}/);
	return match?.[1] ? Number(match[1]) : Number.NaN;
}

/** Nearest-rank percentile over the finite, non-negative values. */
export function pct(values: number[], q: number): number {
	const sorted = values
		.filter((v) => Number.isFinite(v) && v >= 0)
		.sort((a, b) => a - b);
	if (sorted.length === 0) return Number.NaN;
	return (
		sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ??
		Number.NaN
	);
}

export function round2(value: number | undefined): number | undefined {
	return value === undefined || !Number.isFinite(value)
		? undefined
		: Math.round(value * 100) / 100;
}

export function span(values: number[]): Span | null {
	if (values.length === 0) return null;
	return { p50: round2(pct(values, 0.5)), p95: round2(pct(values, 0.95)) };
}

export function summarize(samples: Sample[], row: string): Summary {
	const mine = samples.filter((s) => s.row === row);
	const good = mine.filter((s) => !s.error);
	const pick = (key: keyof Sample) =>
		good.map((s) => Number(s[key])).filter((v) => Number.isFinite(v));
	const stages: Record<string, Span | null> = {};
	for (const key of STAGES) stages[key] = span(pick(key));
	return {
		launches: mine.length,
		failures: mine.length - good.length,
		execToMain: span(mine.map((s) => s.execToMainMs)) ?? {
			p50: undefined,
			p95: undefined,
		},
		mainToPresent: span(pick("mainToPresentMs")),
		execToPresent: span(pick("execToPresentMs")),
		wall: span(good.map((s) => s.wallMs)) ?? {
			p50: undefined,
			p95: undefined,
		},
		surfaces: [
			...new Set(good.map((s) => s.surface).filter(Boolean)),
		] as string[],
		libraryMs: span(pick("libraryMs")),
		pipelineStateMs: span(pick("pipelineStateMs")),
		stages,
	};
}

/** `mainToQueue → queue` for printing a stage row without its suffix. */
export function stageLabel(key: string): string {
	return key.replace(/Ms$/, "");
}
