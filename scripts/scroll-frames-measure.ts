/**
 * The two measurement phases, kept out of the script so each stays readable and the script itself is
 * only the setup, the teardown and the exit code.
 *
 * `short` answers the original question: what do the frames cost, and did the page really scroll.
 * `hitch` answers the follow-up after a user reported 60 fps with a periodic stutter: every frame
 * over the threshold, when it happened, whether it repeats on a fixed period, and whether the host's
 * own timer stalled with it.
 */
import { perfNative } from "@/cli/perf/perf-native.ts";
import { S } from "@/platform/darwin/objc.ts";
import { judge, readMeasurement } from "./scroll-frames.ts";
import { correlate, findStalls, periodOf } from "./scroll-frames-hitch.ts";
import { type DoneFlag, sample } from "./scroll-frames-hitches.ts";
import type { ProbeSurface } from "./scroll-frames-surface.ts";

type Evaluate = (script: string, what: string) => Promise<string>;
type Row = Record<string, unknown>;

/** One percentile of a frame series, rounded to 0.1 ms. */
function at(deltas: readonly number[], q: number): number {
	const sorted = [...deltas].sort((a, b) => a - b);
	const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1));
	return Math.round((sorted[index] ?? 0) * 10) / 10;
}

/** The short run: the frame summary, plus the AppKit facts beside it. */
export async function measureShort(
	evaluate: Evaluate,
	ms: number,
	surface: ProbeSurface,
	done: DoneFlag,
): Promise<Row> {
	await evaluate(`window.__scroll(${ms}); "started"`, "the scroll hook was not called");
	const until = performance.now() + ms + 15_000;
	while (!done.done && performance.now() < until) await Bun.sleep(50);
	const raw = await evaluate("String(window.__scrollResult || '')", "the scroll result");
	const measurement = readMeasurement(raw);
	if (measurement === undefined)
		return { verdict: "refused", refused: `the page posted no measurement: ${raw.slice(0, 120)}` };
	const verdict = judge({ ...measurement, ms });
	return {
		verdict: verdict.ok ? "measured" : "refused",
		...(verdict.ok ? verdict.summary : { refused: verdict.refused }),
		ms,
		occHeld: surface.occlusionHeld,
		primed: surface.primed,
		occlusionState: Number(perfNative().perf_occlusion_state(surface.win) ?? -1n),
		onActiveSpace: S.b0(surface.win, "isOnActiveSpace"),
		scrollTop: measurement.last,
		range: measurement.range,
		movedFrames: measurement.movedFrames,
	};
}

/** The long run: slow frames, their period, and whether the host stalled at the same moments. */
export async function measureHitches(
	evaluate: Evaluate,
	options: { ms: number; forceGc: boolean; done: DoneFlag; noScroll?: boolean | undefined },
): Promise<Row[]> {
	let hostStart = 0;
	const run = await sample(evaluate, {
		totalMs: options.ms,
		done: options.done,
		forceGc: options.forceGc,
		noScroll: options.noScroll,
		onStart: (atMs) => {
			hostStart = atMs;
		},
	});
	if (run.deltas.length === 0)
		return [{ verdict: "refused", refused: "no animation frames were measured" }];
	const stalls = findStalls(run.deltas);
	const period = periodOf(stalls);
	const ticks = run.ticks.gaps();
	// The page's clock starts when it is asked to run, the host's when its recorder starts: the
	// offset between them is the host clock at the request, so a stall and a host gap can be placed.
	const agreement = correlate(stalls, ticks, hostStart - (ticks[0]?.atMs ?? hostStart), 30);
	return [
		{
			verdict: "hitch",
			ms: options.ms,
			visibility: run.visibility,
			movedFrames: run.movedFrames,
			range: run.range,
			frames: run.deltas.length,
			meanMs: Math.round((run.deltas.reduce((sum, d) => sum + d, 0) / run.deltas.length) * 10) / 10,
			p50: at(run.deltas, 0.5),
			p95: at(run.deltas, 0.95),
			p99: at(run.deltas, 0.99),
			max: at(run.deltas, 1),
			stalls: stalls.length,
			period: period ?? "too few stalls to call one",
			forced: run.forced,
			ticksDropped: run.ticks.dropped(),
		},
		{
			verdict: "stalls",
			list: stalls.map((stall) => ({
				atMs: stall.atMs,
				maxGapMs: stall.maxGapMs,
				frames: stall.frames,
			})),
		},
		{
			verdict: "host",
			// Every tick gap, then the ones over the threshold: `maxGapMs` near 16 means the host was
			// smooth, and a host block would raise it above the frame threshold beside the stall.
			maxGapMs: ticks.reduce((max, tick) => Math.max(max, tick.gapMs), 0),
			ticks: ticks.length,
			overThreshold: agreement.hostOver.length,
			stallsWithHostOverlap: agreement.matched,
			stallsWithoutHostOverlap: agreement.unmatched.length,
		},
	];
}
