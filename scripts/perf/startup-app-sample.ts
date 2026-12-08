/**
 * The record the app arm writes, built in one place so the arm and its test share
 * the shape. Every field here has a reader: the budget consumes `totalMs`,
 * `afterSnapshotMs`, `painted`, `framesDrawn` and `shim` (`startup-budget-arms.ts`), and
 * `startup-shipped.ts` prints the dev arm's shim route.
 *
 * `shim` is the load-bearing one: a record without it is read as `unreported`
 * and the budget refuses the run with exit 2, so a merge that drops it turns a
 * good measurement into a refusal.
 */
import type { ShimOriginReport } from "../../src/platform/darwin/shim-loader.ts";
import type { RunConditions } from "./conditions.ts";

/** What the arm writes for one run of the real-app fixture. */
export interface AppSample {
	label: string;
	mode: "app";
	marks: Record<string, number>;
	totalMs: number;
	/** First frame from after the conditions snapshot: the budget's second origin. */
	afterSnapshotMs: number;
	painted: boolean;
	/** rAF callbacks the page counted before reporting; under 1 means nothing painted. */
	framesDrawn: number;
	/** The shim route this process loaded; absent is read as `unreported` and refused. */
	shim?: ShimOriginReport;
	conditions: RunConditions;
}

/** The measurements one run produced, before they are shaped into the record. */
export interface AppSampleInput {
	label: string;
	marks: Record<string, number>;
	totalMs: number;
	painted: boolean;
	framesDrawn: number;
	shim: ShimOriginReport | undefined;
	conditions: RunConditions;
}

export function appSample(input: AppSampleInput): AppSample {
	const { label, marks, totalMs, painted, framesDrawn, shim, conditions } = input;
	return {
		label,
		mode: "app",
		marks,
		totalMs,
		afterSnapshotMs: totalMs - (marks.conditionsDone ?? 0),
		painted,
		framesDrawn,
		shim,
		conditions,
	};
}

/**
 * The frames the page actually drew, or a refusal. A report arriving with a
 * missing or zero count came from a suspended window: it is never a sample, so
 * callers refuse before anything is written rather than timing a fast start.
 */
export function paintedFrames(anchors: Record<string, number>): number {
	const frames = anchors.framesDrawn;
	if (frames === undefined || !Number.isFinite(frames) || frames < 1) {
		throw new Error(
			`startup-app: REFUSED zero frames drawn (framesDrawn=${String(frames)}): ` +
				"the window never painted, so no sample is written",
		);
	}
	return frames;
}
