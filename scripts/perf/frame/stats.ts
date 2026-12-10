/**
 * Row shapes and the summary maths for the frame-attribution sampler. Kept beside the sampler so
 * the measurement path and the printed table share one definition of p50, CPU per second and the
 * scene order; nothing here launches or samples anything.
 */
import type { CpuMark } from "../../../src/cli/perf/cpu-rusage.ts";

export const SCENES = [
	"static",
	"transform",
	"canvas2d",
	"webgl",
	"baseline",
] as const;
export type Scene = (typeof SCENES)[number];

export interface Row {
	scene: Scene;
	round: number;
	frames: number;
	fps: number;
	frameP50Ms: number | null;
	frameP95Ms: number | null;
	longTasks: number;
	webCpu: number | null;
	gpuCpu: number | null;
	visibility: string;
}

export interface RoundLoad {
	round: number;
	before: { load: number; bun: number; pids: number };
	after: { load: number; bun: number; pids: number };
}

export const cpuSeconds = (
	a: CpuMark | undefined,
	b: CpuMark | undefined,
): number | null =>
	a === undefined || b === undefined
		? null
		: (b.userMs + b.sysMs - (a.userMs + a.sysMs)) / 1000;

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

const pick = (rows: Row[], scene: Scene, key: keyof Row): number[] =>
	rows
		.filter((row) => row.scene === scene && row.frames > 0)
		.map((row) => row[key])
		.filter((value): value is number => typeof value === "number");

/** One line per scene: medians across rounds, summed frames and long tasks, CPU per second. */
export function printSummary(rows: Row[]): void {
	for (const scene of SCENES) {
		const mine = rows.filter((row) => row.scene === scene);
		const good = mine.filter((row) => row.frames > 0);
		console.log(
			`frame ${scene.padEnd(10)} n=${good.length} ` +
				`p50 ${fmt(median(pick(rows, scene, "frameP50Ms")))} ` +
				`p95 ${fmt(median(pick(rows, scene, "frameP95Ms")))} ` +
				`fps ${fmt(median(pick(rows, scene, "fps")), 1)} ` +
				`frames ${mine.reduce((sum, row) => sum + row.frames, 0)} ` +
				`long ${mine.reduce((sum, row) => sum + row.longTasks, 0)} ` +
				`web ${fmt(median(pick(rows, scene, "webCpu")), 3)} ` +
				`gpu ${fmt(median(pick(rows, scene, "gpuCpu")), 3)} cpu/s`,
		);
	}
}
