/** The table half of `startup-shipped.ts`: stage medians per arm and the paired verdict. */
import { MAX_LOAD, percentile } from "./startup-budget-summary.ts";

export type Marks = Record<string, number>;

export interface Pair {
	round: number;
	order: "dev-first" | "shipped-first";
	loadDev: number;
	loadShipped: number;
	devMs: number;
	shippedMs: number;
	dev: Marks;
	shipped: Marks;
	/** The dev arm's shim route and load time, when its sample recorded one. */
	devShim?: { kind: string; durationMs?: number };
}

/** One segment as the median over the pairs where both marks exist. */
function segment(
	records: readonly Pair[],
	arm: "dev" | "shipped",
	from: string,
	to: string,
): number | undefined {
	const values = records
		.map((record) => {
			const marks = record[arm];
			const start = marks[from];
			const end = marks[to];
			return start === undefined || end === undefined ? undefined : end - start;
		})
		.filter((value): value is number => value !== undefined);
	return values.length === 0 ? undefined : percentile(values, 0.5);
}

/** Marks each arm records; a segment is n/a when that arm has no such stage. */
const SEGMENTS = [
	["process start -> entry", "processStart", "entryRan"],
	["process start -> entry first line", "processStart", "entryFirstLine"],
	["driver first line -> conditions done", "firstLine", "conditionsDone"],
	["conditions done -> runtime imported", "conditionsDone", "runtimeImported"],
	["runtime imported -> entry", "runtimeImported", "entryRan"],
	["entry -> ready", "entryRan", "readyEvent"],
	["ready -> run returned", "readyEvent", "runReturned"],
	["run returned -> report", "runReturned", "reportAt"],
	["first rAF -> report", "firstRafAt", "reportAt"],
	["process start -> first rAF", "processStart", "firstRafAt"],
	["conditions done -> first rAF", "conditionsDone", "firstRafAt"],
] as const;

/** Median absolute difference between consecutive runs of one arm: the same-arm noise. */
function spread(values: readonly number[]): number {
	const steps = values.slice(1).map((value, index) => Math.abs(value - (values[index] ?? 0)));
	return percentile(steps, 0.5);
}

/** First frame from after the arm's conditions snapshot, when both marks exist. */
function afterSnapshot(marks: Marks): number | undefined {
	const start = marks.conditionsDone;
	const end = marks.firstRafAt;
	return start === undefined || end === undefined ? undefined : end - start;
}

export function print(records: readonly Pair[]): void {
	const dev = records.map((record) => record.devMs);
	const shipped = records.map((record) => record.shippedMs);
	const deltas = records.map((record) => record.shippedMs - record.devMs);
	// The same pairs with each arm's harness rows removed: the delta a reader sees
	// when the instrument is subtracted instead of charged to one arm.
	const afterDeltas = records
		.map((record) => {
			const devAfter = afterSnapshot(record.dev);
			const shippedAfter = afterSnapshot(record.shipped);
			return devAfter === undefined || shippedAfter === undefined
				? undefined
				: shippedAfter - devAfter;
		})
		.filter((value): value is number => value !== undefined);
	const loads = records.flatMap((record) => [record.loadDev, record.loadShipped]);
	const cell = (value: number | undefined): string =>
		value === undefined ? "n/a" : value.toFixed(1);
	console.log(
		`\nn=${records.length} maxLoad ${Math.max(...loads).toFixed(2)} ` +
			`contaminated=${loads.some((value) => value > MAX_LOAD)}`,
	);
	console.log(`dev p50 ${percentile(dev, 0.5).toFixed(1)} ms`);
	console.log(`shipped p50 ${percentile(shipped, 0.5).toFixed(1)} ms`);
	console.log(
		`paired delta (shipped - dev) p50 ${percentile(deltas, 0.5).toFixed(1)} ms ` +
			`min ${Math.min(...deltas).toFixed(1)} max ${Math.max(...deltas).toFixed(1)} ` +
			`shippedFaster ${deltas.filter((value) => value < 0).length}/${deltas.length}`,
	);
	if (afterDeltas.length > 0) {
		console.log(
			`after snapshot (shipped - dev) p50 ${percentile(afterDeltas, 0.5).toFixed(1)} ms ` +
				`min ${Math.min(...afterDeltas).toFixed(1)} max ${Math.max(...afterDeltas).toFixed(1)} ` +
				`shippedFaster ${afterDeltas.filter((value) => value < 0).length}/${afterDeltas.length}`,
		);
	}
	console.log(
		`same-arm noise dev ${spread(dev).toFixed(1)} shipped ${spread(shipped).toFixed(1)} ms`,
	);
	const shims = records.flatMap((record) => (record.devShim ? [record.devShim] : []));
	const shimMs = shims.flatMap((shim) => (shim.durationMs === undefined ? [] : [shim.durationMs]));
	console.log(
		`dev shim ${shims[0]?.kind ?? "n/a"} p50 ` +
			`${shimMs.length === 0 ? "n/a" : percentile(shimMs, 0.5).toFixed(1)} ms`,
	);
	console.log(`\n${"stage".padEnd(40)} ${"dev".padStart(8)} ${"shipped".padStart(8)}`);
	for (const [name, from, to] of SEGMENTS) {
		console.log(
			`${name.padEnd(40)} ${cell(segment(records, "dev", from, to)).padStart(8)} ` +
				`${cell(segment(records, "shipped", from, to)).padStart(8)}`,
		);
	}
}
