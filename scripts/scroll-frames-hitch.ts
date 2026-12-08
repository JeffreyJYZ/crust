/**
 * Characterise a scroll hitch: which frames were slow, when they happened, whether they repeat on a
 * fixed period, and whether the host's own timer callback stalled at the same moment.
 *
 * The distinction this exists to make: a page whose frames are uniformly slow is a rendering deficit,
 * while frames that are mostly 16.7 ms with occasional 40 ms spikes are a periodic block somewhere on
 * the main thread. Those have different fixes, so the probe reports the spikes rather than an average
 * that hides them.
 *
 * Everything here is pure and takes its clock as a parameter, so the arithmetic is tested without a
 * window and without waiting.
 */

/** A frame interval longer than this is a hitch, not jitter. 60 fps is 16.7 ms; a dropped slot is 25. */
export const HITCH_MS = 25;

/** How far a series of stall onsets may spread, relative to its median, and still count as periodic. */
export const PERIOD_TOLERANCE = 0.15;

/** One slow stretch: adjacent frames over the threshold are one event, not one per frame. */
export interface StallEvent {
	/** Milliseconds from the page's own start to the beginning of the first slow frame. */
	atMs: number;
	/** How many adjacent frames were over the threshold. */
	frames: number;
	/** The largest interval inside this stall. */
	maxGapMs: number;
}

/** Whether the stalls repeat on a fixed period, which is what a timer or a scheduled task looks like. */
export interface Period {
	medianMs: number;
	minMs: number;
	maxMs: number;
	periodic: boolean;
}

/** One host timer callback, and how long it had been since the previous one. */
export interface TickGap {
	atMs: number;
	gapMs: number;
}

/** Stalls against the host's own long ticks, so a report can say which process blocked. */
export interface Correlation {
	matched: number;
	unmatched: readonly StallEvent[];
	hostOver: readonly TickGap[];
}

export type Clock = () => number;

const round = (value: number): number => Math.round(value * 10) / 10;

/**
 * Stalls in a frame series. A stall's onset is the start of its first slow frame, so two runs of
 * slow frames separated by a normal frame are two events and two adjacent slow frames are one.
 */
export function findStalls(
	deltas: readonly number[],
	thresholdMs: number = HITCH_MS,
): StallEvent[] {
	const events: StallEvent[] = [];
	let elapsed = 0;
	let current: StallEvent | undefined;
	for (const delta of deltas) {
		const onset = elapsed;
		elapsed += delta;
		if (delta > thresholdMs) {
			if (current === undefined) {
				current = { atMs: round(onset), frames: 1, maxGapMs: round(delta) };
				events.push(current);
			} else {
				current.frames += 1;
				current.maxGapMs = Math.max(current.maxGapMs, round(delta));
			}
		} else {
			current = undefined;
		}
	}
	return events;
}

/**
 * The period the stalls repeat on, or undefined when there are too few to call one. Three is the
 * floor because two gaps give one interval, and one interval is not a period however even it looks.
 */
export function periodOf(
	stalls: readonly StallEvent[],
	tolerance: number = PERIOD_TOLERANCE,
): Period | undefined {
	if (stalls.length < 3) return undefined;
	const gaps: number[] = [];
	for (let index = 1; index < stalls.length; index += 1) {
		gaps.push((stalls[index] as StallEvent).atMs - (stalls[index - 1] as StallEvent).atMs);
	}
	const sorted = [...gaps].sort((a, b) => a - b);
	const medianMs = sorted[Math.floor(sorted.length / 2)] ?? 0;
	const minMs = sorted[0] ?? 0;
	const maxMs = sorted[sorted.length - 1] ?? 0;
	const periodic = medianMs > 0 && (maxMs - minMs) / medianMs <= tolerance;
	return { medianMs: round(medianMs), minMs: round(minMs), maxMs: round(maxMs), periodic };
}

export interface TickRecorder {
	/** Call from every timer callback; the gap is measured against the previous call. */
	record(): void;
	/** Every recorded gap, oldest first. */
	gaps(): TickGap[];
	/** Gaps that overflowed the ring buffer, so a truncation is reported rather than hidden. */
	dropped(): number;
}

/**
 * Delta between consecutive host timer callbacks over a fixed ring buffer, so a long run cannot grow
 * memory. A block on the host thread shows up here as one large gap, which is what makes "the host
 * stalled too" a measurement rather than an inference.
 */
export function createTickRecorder(cap = 16384, clock: Clock = () => performance.now()): TickRecorder {
	const at = new Float64Array(cap);
	const gap = new Float64Array(cap);
	const start = clock();
	let filled = 0;
	let last: number | undefined;
	return {
		record() {
			const now = clock();
			if (last !== undefined) {
				const slot = filled % cap;
				at[slot] = now - start;
				gap[slot] = now - last;
				filled += 1;
			}
			last = now;
		},
		gaps() {
			const kept = Math.min(filled, cap);
			const out: TickGap[] = [];
			// A wrapped buffer's oldest entry is the one about to be overwritten.
			const first = filled > cap ? filled % cap : 0;
			for (let index = 0; index < kept; index += 1) {
				const slot = (first + index) % cap;
				out.push({ atMs: round(at[slot] ?? 0), gapMs: round(gap[slot] ?? 0) });
			}
			return out;
		},
		dropped() {
			return Math.max(0, filled - cap);
		},
	};
}

/**
 * Which process blocked. A page stall is matched to a host tick gap when the host gap's start is
 * within `toleranceMs` of the stall's start, once `offsetMs` has aligned the two clocks.
 */
export function correlate(
	stalls: readonly StallEvent[],
	ticks: readonly TickGap[],
	offsetMs: number,
	toleranceMs: number,
	thresholdMs: number = HITCH_MS,
): Correlation {
	const hostOver = ticks.filter((tick) => tick.gapMs > thresholdMs);
	const unmatched = stalls.filter(
		(stall) => !hostOver.some((tick) => Math.abs(tick.atMs - (stall.atMs + offsetMs)) <= toleranceMs),
	);
	return { matched: stalls.length - unmatched.length, unmatched, hostOver };
}
