/**
 * The CPU attribution summary: per-arm medians, the paired CPU and wall differences, the
 * CPU-or-wait verdict (CPU paired difference at least half the wall difference reads CPU, under
 * half reads wait), and per-segment wall/CPU rows from a sample record's marks. Split from the
 * instrument so each piece is unit-testable without launching anything.
 */
import { percentile } from "./startup-budget-summary.ts";
import type { CpuMark, CpuTime } from "../../src/cli/perf/cpu-rusage.ts";

export const cpuTotalMs = (t: CpuTime): number => t.userMs + t.sysMs;

export interface ArmCpu {
	sampleMs: number;
	paint: CpuTime;
}

export interface CpuPair {
	round: number;
	bare: ArmCpu;
	app: ArmCpu;
}

/** The sample fields this instrument reads; other arms' records may carry more, never less. */
export interface CpuSampleRecord {
	marks: Record<string, number>;
	cpuMarks?: Record<string, CpuMark>;
	totalMs: number;
}

export interface SegmentRow {
	name: string;
	wallMs: number;
	cpuMs: number | undefined;
	ratio: number | undefined;
}

/**
 * Consecutive marks in wall order, each with its wall delta and, where both endpoints recorded
 * rusage, its CPU delta and their ratio. The first segment runs from process start, whose CPU
 * is zero by definition. A segment ending at a mark with no rusage reading (a page anchor, say)
 * carries wall only.
 */
export function segmentRows(record: CpuSampleRecord): SegmentRow[] {
	const entries = Object.entries(record.marks)
		.filter(([name]) => name !== "processStart")
		.sort((a, b) => a[1] - b[1]);
	const rows: SegmentRow[] = [];
	let prevName: string | undefined;
	let prevWall = 0;
	for (const [name, wall] of entries) {
		const curr = record.cpuMarks?.[name];
		const prevCpu = prevName === undefined ? undefined : record.cpuMarks?.[prevName];
		let cpuMs: number | undefined;
		if (curr !== undefined && prevName === undefined) cpuMs = cpuTotalMs(curr);
		else if (curr !== undefined && prevCpu !== undefined)
			cpuMs = cpuTotalMs(curr) - cpuTotalMs(prevCpu);
		const wallMs = wall - prevWall;
		rows.push({
			name,
			wallMs,
			cpuMs,
			ratio: cpuMs === undefined || wallMs <= 0 ? undefined : cpuMs / wallMs,
		});
		prevName = name;
		prevWall = wall;
	}
	return rows;
}

export interface CpuSummary {
	bareCpuMs: number;
	appCpuMs: number;
	cpuDiffMs: number;
	realDiffMs: number;
}

/** Medians per arm and of the paired differences, so drift shared by both arms cancels. */
export function summarizePairs(pairs: readonly CpuPair[]): CpuSummary {
	if (pairs.length === 0) throw new RangeError("summarizePairs needs at least one pair");
	const med = (values: readonly number[]): number => percentile(values, 0.5);
	return {
		bareCpuMs: med(pairs.map((p) => cpuTotalMs(p.bare.paint))),
		appCpuMs: med(pairs.map((p) => cpuTotalMs(p.app.paint))),
		cpuDiffMs: med(pairs.map((p) => cpuTotalMs(p.app.paint) - cpuTotalMs(p.bare.paint))),
		realDiffMs: med(pairs.map((p) => p.app.sampleMs - p.bare.sampleMs)),
	};
}

export function verdictLine(summary: CpuSummary): string {
	if (summary.realDiffMs <= 0) {
		return (
			`verdict: inconclusive, median wall difference ${summary.realDiffMs} ms is not positive ` +
			`(median CPU difference ${summary.cpuDiffMs.toFixed(3)} ms)`
		);
	}
	if (summary.cpuDiffMs >= summary.realDiffMs / 2) {
		return (
			`verdict: CPU, median paired CPU difference ${summary.cpuDiffMs.toFixed(3)} ms against median ` +
			`wall difference ${summary.realDiffMs} ms: the extra time is mostly work the app arm process did itself`
		);
	}
	return (
		`verdict: wait, median paired CPU difference ${summary.cpuDiffMs.toFixed(3)} ms against median ` +
		`wall difference ${summary.realDiffMs} ms: most of the extra time elapsed without the app arm process consuming CPU`
	);
}
