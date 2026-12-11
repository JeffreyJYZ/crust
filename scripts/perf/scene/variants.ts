/**
 * Per-variant normalisation: cost, jank counts, latency and the bloom precision that decides
 * whether the pixel paths are even the same work.
 */
import { bloomHalfFloat, num, record, text } from "./fields.ts";
import type { Json, VariantStats } from "./schema.ts";

const COST_KEYS = {
	p50: ["p50", "p50Ms", "frameP50", "frameP50Ms", "costP50", "medianMs", "median"],
	p95: ["p95", "p95Ms", "frameP95", "frameP95Ms", "costP95"],
	p99: ["p99", "p99Ms", "frameP99", "frameP99Ms", "costP99"],
	max: ["max", "maxMs", "frameMax", "frameMaxMs", "costMax"],
} as const;

export const variantOf = (value: unknown, nameHint: string): VariantStats => {
	const item = record(value);
	const cost = record(item.cost);
	const latency = record(item.latency ?? item.input);
	const missing: string[] = [];
	const need = (label: string, got: number | null): number | null => {
		if (got === null) missing.push(label);
		return got;
	};
	const flat = { ...record(cost), ...item };
	return {
		name: text(item, ["name", "label", "variant"]) ?? nameHint,
		frames: need("frames", num(item, ["frames", "samples", "frameCount"])),
		p50: need("p50", num(flat, COST_KEYS.p50)),
		p95: need("p95", num(flat, COST_KEYS.p95)),
		p99: need("p99", num(flat, COST_KEYS.p99)),
		max: need("max", num(flat, COST_KEYS.max)),
		over16_7: need("over16_7", num(item, ["over16_7", "over16", "framesOver16_7", "over16ms"])),
		over33: need("over33", num(item, ["over33", "framesOver33", "over33ms"])),
		latencyP50: num(latency, ["p50", "p50Ms"]) ?? num(item, ["latencyP50", "latencyP50Ms"]),
		latencyP95: num(latency, ["p95", "p95Ms"]) ?? num(item, ["latencyP95", "latencyP95Ms"]),
		latencySamples:
			num(latency, ["samples", "frames", "count"]) ?? num(item, ["latencySamples"]),
		halfFloat: bloomHalfFloat(item) ?? bloomHalfFloat(record(item.bloom)),
		drawCalls: num(item, ["drawCalls", "draw_calls", "drawsPerFrame"]),
		gpuMs: num(item, ["gpuMs", "gpuTimeMs", "gpu"]),
		cpuMs: num(item, ["cpuMs", "encodeMs", "cpu"]),
		missing,
	};
};

export const variantsOf = (source: Json): VariantStats[] => {
	const raw = source.variants ?? source.runs ?? source.levels ?? source.results;
	if (Array.isArray(raw)) return raw.map((item, index) => variantOf(item, `variant-${index}`));
	if (typeof raw === "object" && raw !== null) {
		return Object.entries(raw as Json).map(([name, item]) => variantOf(item, name));
	}
	return [variantOf(source, text(source, ["variant"]) ?? "variant-0")];
};
