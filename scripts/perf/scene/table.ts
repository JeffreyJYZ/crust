/**
 * The one table and the realistic-game reading. Cost is a ceiling, never a sustained frame rate:
 * a frame that costs 12 ms cannot be presented more often than every 12 ms, and the deadline math
 * below only says how often the cost would miss a 60 Hz or a 30 Hz budget.
 */
import type { SceneResult, VariantStats } from "./schema.ts";

export const BUDGET_60_HZ_MS = 1000 / 60;
export const BUDGET_30_HZ_MS = 1000 / 30;

const ms = (value: number | null): string => (value === null ? "n/a" : value.toFixed(2));
const count = (value: number | null): string => (value === null ? "n/a" : String(value));
const fps = (value: number | null): string =>
	value === null || value <= 0 ? "n/a" : (1000 / value).toFixed(0);

const share = (over: number | null, frames: number | null): number | null => {
	if (over === null || frames === null || frames <= 0) return null;
	return over / frames;
};

const percent = (value: number | null): string =>
	value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;

/** One row per stack and variant, in the order the brief lists the columns. */
export function renderTable(results: readonly SceneResult[]): string[] {
	const head =
		"stack    variant     p50    p95    p99    max   >16.7  >33   fps@50  lat p50  lat p95  load start/end";
	const lines = [head];
	for (const result of results) {
		for (const v of result.variants) {
			const label = [
				result.stack.padEnd(8),
				v.name.padEnd(11),
				ms(v.p50).padStart(6),
				ms(v.p95).padStart(6),
				ms(v.p99).padStart(6),
				ms(v.max).padStart(6),
				count(v.over16_7).padStart(6),
				count(v.over33).padStart(4),
				fps(v.p50).padStart(7),
				ms(v.latencyP50).padStart(8),
				ms(v.latencyP95).padStart(8),
			].join(" ");
			const load = `  ${ms(result.loadStart)}/${ms(result.loadEnd)}`;
			lines.push(label + load);
		}
	}
	return lines;
}

const pickBatched = (result: SceneResult): VariantStats | undefined =>
	result.variants.find((v) => /batched/i.test(v.name) && !/unbatched/i.test(v.name)) ??
	result.variants[0];

function jank(v: VariantStats, budget: number, hz: number): string {
	const over = budget === BUDGET_60_HZ_MS ? v.over16_7 : v.over33;
	const fraction = share(over, v.frames);
	if (fraction === null) return `${hz} Hz: n/a (frames over ${budget.toFixed(1)} ms unreported)`;
	const dropsPerSecond = fraction * hz;
	return (
		`${hz} Hz: ${percent(fraction)} of frames miss the ${budget.toFixed(1)} ms budget` +
		` (~${dropsPerSecond.toFixed(1)} missed presents/s if drawn at ${hz} Hz)`
	);
}

/** What each stack would sustain, and the jank that implies at 60 Hz and at 30 Hz. */
export function realisticReading(results: readonly SceneResult[]): string[] {
	const lines: string[] = [];
	for (const result of results) {
		const v = pickBatched(result);
		if (v === undefined) {
			lines.push(`${result.stack}: no variant to read`);
			continue;
		}
		lines.push(
			`${result.stack} (${v.name}): ceiling ${fps(v.p50)} fps at the median frame,` +
				` ${fps(v.p95)} fps if 95% of frames must hold; p99 ${ms(v.p99)} ms, max ${ms(v.max)} ms`,
		);
		lines.push(`  ${jank(v, BUDGET_60_HZ_MS, 60)}`);
		lines.push(`  ${jank(v, BUDGET_30_HZ_MS, 30)}`);
	}
	lines.push(
		"  Model: cost-to-cadence only. Both producers force completion per frame, so this is a",
		"  ceiling on a quiet machine, not a measured presented frame rate, and not OS-input lag.",
	);
	return lines;
}
