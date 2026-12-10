/**
 * Timing helpers for `startup-nav.ts`: one summary per mode, and a benchmark
 * that repeats a call `inner` times per sample so sub-microsecond work is
 * measurable instead of rounding to zero.
 */

export interface Summary {
	name: string;
	n: number;
	p50: number;
	p95: number;
	min: number;
	max: number;
}

export const ITERATIONS = 300;

function quantile(sorted: readonly number[], q: number): number {
	const at = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)));
	return sorted[at] ?? 0;
}

export async function bench(
	name: string,
	fn: () => Promise<unknown>,
	warmup = 30,
	inner = 1,
): Promise<Summary> {
	for (let i = 0; i < warmup; i++) await fn();
	const samples: number[] = [];
	for (let i = 0; i < ITERATIONS; i++) {
		const start = performance.now();
		for (let round = 0; round < inner; round++) await fn();
		samples.push((performance.now() - start) / inner);
	}
	samples.sort((left, right) => left - right);
	const round = (value: number): number => Math.round(value * 1000) / 1000;
	return {
		name,
		n: samples.length,
		p50: round(quantile(samples, 0.5)),
		p95: round(quantile(samples, 0.95)),
		min: round(samples[0] ?? 0),
		max: round(samples[samples.length - 1] ?? 0),
	};
}
