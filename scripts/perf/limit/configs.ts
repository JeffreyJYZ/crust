/**
 * Config list for the limit probe, derived from `spec.json` so the page, the harness and the written
 * specification cannot drift. Base values come straight from the spec; the ramp doubles the largest
 * measured value of an axis while that axis is still under the frame budget.
 */
import { type Axis, BUDGET_MS, median, type Row } from "./stats.ts";

export interface LimitSpec {
	version: number;
	axes: Record<
		string,
		{
			values: number[];
			ramp?: { multiplier: number; untilCostMs: number; cap: number };
		}
	>;
}

export interface Cfg {
	id: string;
	axis: Axis;
	value: number;
}

export const AXIS_OF: Record<string, Axis> = {
	geometry: "geometry",
	fill: "fill",
	drawCalls: "calls",
	canvas2d: "canvas2d",
};

const prefixOf = (axis: Axis): string =>
	axis === "canvas2d" ? "canvas" : axis === "calls" ? "calls" : axis;

export function baseConfigs(spec: LimitSpec): Cfg[] {
	const configs: Cfg[] = [{ id: "null", axis: "null", value: 0 }];
	for (const [key, axis] of Object.entries(AXIS_OF)) {
		for (const value of spec.axes[key]?.values ?? [])
			configs.push({ id: `${prefixOf(axis)}-${value}`, axis, value });
	}
	return configs;
}

export function rampAdditions(
	spec: LimitSpec,
	rows: Row[],
	configs: Cfg[],
): Cfg[] {
	const added: Cfg[] = [];
	for (const [key, axis] of Object.entries(AXIS_OF)) {
		const ramp = spec.axes[key]?.ramp;
		if (!ramp) continue;
		const mine = configs.filter((cfg) => cfg.axis === axis);
		const largest = mine.reduce((max, cfg) => Math.max(max, cfg.value), 0);
		const costs = rows
			.filter((row) => row.axis === axis && row.value === largest)
			.map((row) => row.costP50);
		const cost = median(
			costs.filter((c): c is number => typeof c === "number"),
		);
		if (cost === null || cost >= BUDGET_MS) continue;
		const next = largest * ramp.multiplier;
		if (next > ramp.cap) continue;
		added.push({ id: `${prefixOf(axis)}-${next}`, axis, value: next });
	}
	return added;
}
