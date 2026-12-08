/**
 * The pure half of the scroll-frame probe: the percentile summary of frame intervals, the parser for
 * what the page reported, and the verdict that refuses a run which proved nothing. Kept out of the
 * AppKit script so all of it is testable without a window.
 *
 * The verdict exists because a friendly number printed from zero frames reads as a measurement. Every
 * refusal names the fact that was missing, so a run cannot pass by never scrolling.
 */

/** Intervals between animation frames, in ms, plus the scroll facts the page observed. */
export interface PageMeasurement {
	deltas: number[];
	/** Frames where `scrollY` actually changed; zero means `scrollBy` did nothing. */
	movedFrames: number;
	/** Largest minus smallest `scrollY`, in px. */
	range: number;
	first: number;
	last: number;
	height: number;
	viewport: number;
	visibility: string;
}

/** What a healthy run prints: the frame summary and the window facts it was measured in. */
export interface FrameSummary {
	frames: number;
	p50: number;
	p95: number;
	max: number;
}

/** A run's evidence: the page's measurement plus the window length it was asked to run for. */
export interface ScrollEvidence extends PageMeasurement {
	ms: number;
}

export type Verdict = { ok: true; summary: FrameSummary } | { ok: false; refused: string };

/**
 * The frame rate every run must at least have produced. Far below 60 so a slow or loaded machine
 * passes, far above a page whose frame clock WebKit suspended, which is the failure this catches.
 */
export const MIN_FPS = 20;

/** Nearest-rank percentile over an ascending list, rounded to 0.1 ms. */
function at(sorted: readonly number[], q: number): number {
	const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
	return Math.round((sorted[index] ?? 0) * 10) / 10;
}

/** p50, p95 and max of the frame intervals. Throws on zero frames rather than inventing a number. */
export function summarise(deltas: readonly number[]): FrameSummary {
	if (deltas.length === 0) throw new Error("summarise: no frames were measured");
	const sorted = [...deltas].sort((a, b) => a - b);
	return { frames: sorted.length, p50: at(sorted, 0.5), p95: at(sorted, 0.95), max: at(sorted, 1) };
}

/**
 * Refuse a run that did not prove it scrolled. Order matters: a page with no scroll extent is named
 * before its frame count, and zero frames is named before the plausible-count floor, because those
 * are different failures with different fixes.
 */
export function judge(evidence: ScrollEvidence): Verdict {
	const { deltas, ms, movedFrames, range, height, viewport } = evidence;
	if (!Number.isFinite(ms) || ms <= 0) return { ok: false, refused: `measure window ${ms} ms is not positive` };
	if (!(height > viewport))
		return { ok: false, refused: `page has no scroll extent: height ${height} <= viewport ${viewport}` };
	if (deltas.length === 0) return { ok: false, refused: "no animation frames were measured" };
	const floor = Math.floor((ms / 1000) * MIN_FPS);
	if (deltas.length < floor)
		return {
			ok: false,
			refused: `only ${deltas.length} frames in ${ms} ms, under ${floor} for ${MIN_FPS} fps`,
		};
	if (movedFrames === 0 || range <= 0)
		return {
			ok: false,
			refused: `scrollTop never moved: ${movedFrames} moved frames, range ${range} px`,
		};
	return { ok: true, summary: summarise(deltas) };
}

/** Read what the page posted back, or `undefined` when the shape is not a measurement. */
export function readMeasurement(raw: string): PageMeasurement | undefined {
	if (raw.trim() === "") return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return undefined;
	}
	if (typeof parsed !== "object" || parsed === null) return undefined;
	const row = parsed as Record<string, unknown>;
	const deltas = row.deltas;
	if (!Array.isArray(deltas) || !deltas.every((d) => typeof d === "number" && Number.isFinite(d)))
		return undefined;
	const numbers = ["movedFrames", "range", "first", "last", "height", "viewport"] as const;
	for (const key of numbers) {
		const value = row[key];
		if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
	}
	if (typeof row.visibility !== "string") return undefined;
	return {
		deltas,
		movedFrames: row.movedFrames as number,
		range: row.range as number,
		first: row.first as number,
		last: row.last as number,
		height: row.height as number,
		viewport: row.viewport as number,
		visibility: row.visibility,
	};
}
