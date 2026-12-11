/**
 * The canonical input contract for the scene comparison, documented in
 * `docs/reviews/perf/53-scene-compare.md`. Both producers write one result file per stack.
 */

export type Json = Record<string, unknown>;

export interface FrameReadback {
	/** SHA-256 the producer recorded for these bytes. */
	sha256: string;
	width: number;
	height: number;
	format: "raw" | "ppm";
	/** Inline base64 of the raw/PPM bytes, when the producer embedded them. */
	base64?: string;
	/** Path to the raw/PPM file, resolved against the result file's directory. */
	path?: string;
}

export interface VariantStats {
	name: string;
	frames: number | null;
	p50: number | null;
	p95: number | null;
	p99: number | null;
	max: number | null;
	over16_7: number | null;
	over33: number | null;
	latencyP50: number | null;
	latencyP95: number | null;
	latencySamples: number | null;
	/** Half-float bloom targets `true`, RGBA8 fallback `false`, unstated `null`. */
	halfFloat: boolean | null;
	drawCalls: number | null;
	gpuMs: number | null;
	cpuMs: number | null;
	missing: string[];
}

export interface SceneResult {
	stack: string;
	file: string;
	loadStart: number | null;
	loadEnd: number | null;
	contaminated: boolean;
	variants: VariantStats[];
	parity: FrameReadback | null;
	/** How frame 0 was read back, e.g. `private-texture`. */
	readbackKind: string | null;
	/** How each frame was forced to completion, e.g. `waitUntilCompleted`. */
	completion: string | null;
	/** What the latency figure measures on this stack. */
	latencyKind: string | null;
	missing: string[];
}
