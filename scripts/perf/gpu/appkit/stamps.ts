/** Stamp parsing and the percentile maths for the AppKit first-frame runner. Pure, no spawning. */

export const MODES = ["window-only", "draw", "draw-layer"] as const;
export type Mode = (typeof MODES)[number];

export interface ChildStamps {
	mainNs: number;
	policyNs: number;
	orderNs: number;
	frameNs: number;
	cpuNs: number;
	pixel: string;
	painted: number;
	visible: number;
	onscreen: number;
}

export interface Sample {
	mode: Mode;
	execToMain: number;
	mainToFrame: number;
	execToFrame: number;
	connect: number;
	window: number;
	draw: number;
	cpuMs: number;
	pixel: string;
	painted: number;
	visible: number;
	onscreen: number;
	load: number;
}

function pick(stdout: string, key: string): string | undefined {
	for (const line of stdout.split("\n")) {
		if (line.startsWith(`${key} `))
			return line.slice(key.length + 1).trim();
	}
	return undefined;
}

export function parseStamps(stdout: string): ChildStamps | undefined {
	const mainNs = Number(pick(stdout, "MAIN_NS"));
	const frameNs = Number(pick(stdout, "FRAME_NS"));
	if (!Number.isFinite(mainNs) || !Number.isFinite(frameNs)) return undefined;
	return {
		mainNs,
		policyNs: Number(pick(stdout, "POLICY_NS") ?? mainNs),
		orderNs: Number(pick(stdout, "ORDER_NS") ?? mainNs),
		frameNs,
		cpuNs: Number(pick(stdout, "CPU_NS") ?? "0"),
		pixel: pick(stdout, "PIXEL") ?? "none",
		painted: Number(pick(stdout, "PAINTED") ?? "0"),
		visible: Number(pick(stdout, "VISIBLE") ?? "0"),
		onscreen: Number(pick(stdout, "ONSCREEN") ?? "0"),
	};
}

export function percentile(sorted: number[], fraction: number): number {
	if (sorted.length === 0) return Number.NaN;
	const index = Math.min(
		sorted.length - 1,
		Math.ceil(fraction * sorted.length) - 1,
	);
	return sorted[Math.max(0, index)] ?? Number.NaN;
}

/** `p50 / p95`, the shape every table cell uses. */
export function pair(values: number[]): string {
	if (values.length === 0) return "n/a";
	const sorted = [...values].sort((a, b) => a - b);
	return `${percentile(sorted, 0.5).toFixed(1)} / ${percentile(sorted, 0.95).toFixed(1)}`;
}

export function median(values: number[]): number {
	if (values.length === 0) return Number.NaN;
	return percentile(
		[...values].sort((a, b) => a - b),
		0.5,
	);
}
