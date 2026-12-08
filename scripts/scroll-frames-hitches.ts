/**
 * The long-run half of the hitch probe: run the page once for the whole window while the host keeps
 * its own timer recorder running, then read the page's result in a single evaluation at the end.
 *
 * The single evaluation is a requirement proved by measurement, not taste. Asking the page for its
 * state every 100 ms while it scrolled produced 16 stalls in 60 s; the identical run with no polling
 * produced 3, and two of those were the host's own slice handoffs. A probe that polls is measuring
 * itself, so the page now signals completion with a `fetch` and the host never touches it mid-run.
 */
import { createTickRecorder, type TickRecorder } from "./scroll-frames-hitch.ts";

/** How long the host waits for the page's own done signal before calling the run dead. */
export const RUN_CAP_MS = 30 * 60 * 1000;

/** The page's completion poll: one plain boolean in the host, never an evaluation in the page. */
export interface DoneFlag {
	done: boolean;
}

export interface Sampled {
	deltas: number[];
	requestedMs: number;
	movedFrames: number;
	range: number;
	first: number;
	last: number;
	height: number;
	viewport: number;
	visibility: string;
	/** The host's own timer gaps over the same wall window. */
	ticks: TickRecorder;
	/** Garbage collections the host forced, and their measured pause. */
	forced: Array<{ atMs: number; pauseMs: number }>;
}

/** Bound one promise, so a missing WebKit completion answers instead of hanging the probe. */
async function bounded<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const cap = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`the page never answered: ${what} after ${ms} ms`)), ms);
	});
	try {
		return await Promise.race([work, cap]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

/** The host's own clock at the moment the page is asked to start, so the two clocks can be aligned. */
export interface SampleOptions {
	totalMs: number;
	done: DoneFlag;
	/** Force a collection at the midpoint once, to measure its pause on this machine. */
	forceGc?: boolean | undefined;
	/** Called with the host time each recorded tick, for the alignment offset. */
	onStart?: (atMs: number) => void;
	/** Leave the page's `scrollTo` out but keep its rAF loop, so scroll work is separated from WebKit's. */
	noScroll?: boolean | undefined;
}

/**
 * Run the page for `totalMs` with nothing else on the host thread, then read its one result. The
 * tick recorder runs off the same timer the pump uses, so a host block shows up in its gaps.
 */
export async function sample(
	evaluate: (script: string, what: string) => Promise<string>,
	options: SampleOptions,
): Promise<Sampled> {
	const ticks = createTickRecorder();
	const keepAlive = setInterval(() => ticks.record(), 16);
	keepAlive.unref?.();
	const forced: Array<{ atMs: number; pauseMs: number }> = [];
	const started = performance.now();
	options.onStart?.(Math.round(started));
	let gcTimer: ReturnType<typeof setTimeout> | undefined;
	if (options.forceGc) {
		// One collection at the midpoint, timed by the host so its pause is a measurement. It runs
		// while the page scrolls, which is the arm that would expose a real collector hitch.
		gcTimer = setTimeout(() => {
			const at = performance.now() - started;
			Bun.gc(true);
			forced.push({ atMs: Math.round(at), pauseMs: Math.round(performance.now() - started - at) });
		}, Math.floor(options.totalMs / 2));
		gcTimer.unref?.();
	}
	try {
		await evaluate(
			`window.__scroll(${options.totalMs}, ${options.noScroll === true ? "false" : "true"}); "started"`,
			"the scroll hook was not called",
		);
		const until = performance.now() + Math.min(RUN_CAP_MS, options.totalMs + 60_000);
		while (!options.done.done && performance.now() < until) await Bun.sleep(50);
		if (!options.done.done) throw new Error(`the page did not finish within the run cap`);
		const raw = await bounded(
			evaluate("String(window.__scrollResult || '')", "the scroll result"),
			10_000,
			"the scroll result",
		);
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		return {
			deltas: parsed.deltas as number[],
			requestedMs: options.totalMs,
			movedFrames: Number(parsed.movedFrames ?? 0),
			range: Number(parsed.range ?? 0),
			first: Number(parsed.first ?? 0),
			last: Number(parsed.last ?? 0),
			height: Number(parsed.height ?? 0),
			viewport: Number(parsed.viewport ?? 0),
			visibility: String(parsed.visibility ?? "unknown"),
			ticks,
			forced,
		};
	} finally {
		clearInterval(keepAlive);
		if (gcTimer !== undefined) clearTimeout(gcTimer);
	}
}
