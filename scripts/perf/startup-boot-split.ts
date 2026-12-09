/**
 * The boot split: wall-ordered segments from an app record's boot marks, each labelled
 * by the owner of the work immediately before its arriving mark, so the `entryRan` to
 * `readyEvent` span stops reading as one crust number. Wall order, not chain order,
 * because the shipped fixture's floating `main()` interleaves with `startApp`'s
 * fallback bridge start and plugin mount: the mount marks stamp before `entryRan`
 * while the mount finishes after the windows open, and process rusage partitions CPU
 * correctly only between consecutive stamps in execution order. Fixture harness work
 * (the conditions snapshot, plugin registration, the occlusion disable and the
 * off-Space wake) is labelled fixture, runtime work crust, and segments where the two
 * flows interleave mixed. Marks sit at real boundaries only: the runtime stamps its
 * own in `src/boot-marks-lazy.ts` behind the probe gate, the fixture stamps its own in
 * `main.ts`. Page anchors are not chain marks and never enter a row. Chains and labels
 * live in `startup-boot-split-labels.ts`.
 */
import { type CpuSampleRecord, cpuTotalMs } from "./startup-cpu-summary.ts";
import {
	ARRIVING,
	DEV_CHAIN,
	PAIR_OVERRIDES,
	type SegmentLabel,
	SHIPPED_CHAIN,
} from "./startup-boot-split-labels.ts";

export type BootOwner = "crust" | "fixture" | "mixed" | "other";

export interface BootRow {
	from: string;
	to: string;
	label: string;
	owner: BootOwner;
	wallMs: number;
	cpuMs: number | undefined;
	/** True when the segment lies between `entryRan` and `readyEvent` in wall order. */
	inSpan: boolean;
	/** True when the segment ends at or before `entryRan` in wall order. */
	preEntry: boolean;
}

export interface BootTotals {
	crustMs: number;
	fixtureMs: number;
	mixedMs: number;
	otherMs: number;
	cpuMs: number;
	wallMs: number;
}

function classify(from: string, to: string, inSpan: boolean): SegmentLabel {
	const pair = PAIR_OVERRIDES[`${from}->${to}`];
	if (pair !== undefined) return pair;
	const arriving = ARRIVING[to];
	if (arriving !== undefined) return arriving;
	if (inSpan) return { label: "run to ready, subdivided marks absent", owner: "crust" };
	return { label: `${from} to ${to}`, owner: "other" };
}

interface Stamp {
	name: string;
	wall: number;
	cpu: number | undefined;
}

/** Boot rows in execution order: stamps sorted by wall, then by cumulative CPU for same-ms ties. */
export function bootRows(record: CpuSampleRecord): BootRow[] {
	const chain: readonly string[] =
		record.marks.runtimeImported !== undefined ? DEV_CHAIN : SHIPPED_CHAIN;
	const stamps: Stamp[] = [{ name: "processStart", wall: 0, cpu: 0 }];
	for (const name of chain) {
		if (name === "processStart") continue;
		const wall = record.marks[name];
		if (wall === undefined) continue;
		const mark = record.cpuMarks?.[name];
		stamps.push({ name, wall, cpu: mark === undefined ? undefined : cpuTotalMs(mark) });
	}
	stamps.sort(
		(a, b) =>
			a.wall - b.wall ||
			(a.cpu ?? Number.MAX_SAFE_INTEGER) - (b.cpu ?? Number.MAX_SAFE_INTEGER),
	);
	const entryIndex = stamps.findIndex((stamp) => stamp.name === "entryRan");
	const readyIndex = stamps.findIndex((stamp) => stamp.name === "readyEvent");
	const rows: BootRow[] = [];
	for (let index = 1; index < stamps.length; index += 1) {
		const from = stamps[index - 1] as Stamp;
		const to = stamps[index] as Stamp;
		const inSpan =
			entryIndex >= 0 &&
			readyIndex > entryIndex &&
			index - 1 >= entryIndex &&
			index <= readyIndex;
		const { label, owner } = classify(from.name, to.name, inSpan);
		rows.push({
			from: from.name,
			to: to.name,
			label,
			owner,
			wallMs: to.wall - from.wall,
			cpuMs: to.cpu === undefined || from.cpu === undefined ? undefined : to.cpu - from.cpu,
			inSpan,
			preEntry: entryIndex >= 0 && index <= entryIndex,
		});
	}
	return rows;
}

/** CPU and wall summed by owner; a segment without rusage adds wall only. */
export function bootTotals(rows: readonly BootRow[]): BootTotals {
	const totals: BootTotals = {
		crustMs: 0,
		fixtureMs: 0,
		mixedMs: 0,
		otherMs: 0,
		cpuMs: 0,
		wallMs: 0,
	};
	for (const row of rows) {
		totals.wallMs += row.wallMs;
		if (row.cpuMs === undefined) continue;
		totals.cpuMs += row.cpuMs;
		if (row.owner === "crust") totals.crustMs += row.cpuMs;
		else if (row.owner === "fixture") totals.fixtureMs += row.cpuMs;
		else if (row.owner === "mixed") totals.mixedMs += row.cpuMs;
		else totals.otherMs += row.cpuMs;
	}
	return totals;
}

const ms = (value: number): string => value.toFixed(3);

function totalsLine(scope: string, totals: BootTotals): string {
	return (
		`boot ${scope} crust ${ms(totals.crustMs)} ms fixture ${ms(totals.fixtureMs)} ms ` +
		`mixed ${ms(totals.mixedMs)} ms other ${ms(totals.otherMs)} ms cpu ${ms(totals.cpuMs)} ms`
	);
}

/** The printed split: one line per segment, then span, pre-entry and whole-boot owner totals. */
export function bootSplitLines(record: CpuSampleRecord): string[] {
	const rows = bootRows(record);
	const lines = rows.map(
		(row) =>
			`  boot ${row.label} [${row.owner}] wall ${row.wallMs} ms cpu ${row.cpuMs === undefined ? "-" : `${ms(row.cpuMs)} ms`}`,
	);
	lines.push(totalsLine("entry->ready", bootTotals(rows.filter((row) => row.inSpan))));
	lines.push(totalsLine("pre-entry", bootTotals(rows.filter((row) => row.preEntry))));
	lines.push(totalsLine("whole", bootTotals(rows)));
	return lines;
}
