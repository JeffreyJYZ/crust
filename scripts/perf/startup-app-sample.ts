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
import type { CpuMark } from "../../src/cli/perf/cpu-rusage.ts";

/**
 * Native mark indices, in C order (`shim/prelude.c`): `shimLoaded` is the
 * dlopen constructor stamp when it runs, otherwise the first bracket sets the
 * origin and that index stays absent. Values are nanosecond deltas from the
 * origin, so differences between two native marks are exact even though the
 * calibration that places the origin on the process timeline is not.
 */
export const NATIVE_MARK_NAMES = [
	"shimLoaded",
	"appLoadEntered",
	"appLoadDone",
	"firstPumpEntered",
	"windowNewEntered",
	"windowCreated",
	"webviewConfigDone",
	"webviewCreated",
	"loadRequestEntered",
	"loadRequestBuilt",
	"loadRequestIssued",
	"menuInstallEntered",
	"menuInstalled",
	"firstFrameReportReceived",
] as const;

/** Nanosecond deltas from the native origin, by mark name; absent means unset. */
export type NativeMarks = Partial<Record<(typeof NATIVE_MARK_NAMES)[number], number>>;

/** Index of the JS-set report receipt mark, the calibration anchor. */
export const FIRST_FRAME_REPORT_MARK = 13;

/**
 * The gate, exactly as the probe occlusion gate reads it (`probe-occlusion.ts`):
 * both launcher flags, each exactly "1". The C gate in `shim/prelude.c` reads the
 * same pair from launch env, and no config key or caller can enable either side.
 */
export function nativeMarksEnabled(env: Record<string, string | undefined> = process.env): boolean {
	return env.CRUST_STARTUP_PROBE_OCCLUSION === "1" && env.CRUST_TEST === "1";
}

/** Read every native mark through one delta function; -1 or non-finite omits it. */
export function nativeMarkRecord(deltaNs: (index: number) => number): NativeMarks {
	const marks: NativeMarks = {};
	for (const [index, name] of NATIVE_MARK_NAMES.entries()) {
		const value = deltaNs(index);
		if (Number.isFinite(value) && value >= 0) marks[name] = value;
	}
	return marks;
}

/** What the arm writes for one run of the real-app fixture. */
export interface AppSample {
	label: string;
	mode: "app";
	marks: Record<string, number>;
	/** Per-mark rusage readings beside `marks`; present only when the arm recorded them. */
	cpuMarks?: Record<string, CpuMark>;
	totalMs: number;
	/** First frame from after the conditions snapshot: the budget's second origin. */
	afterSnapshotMs: number;
	painted: boolean;
	/** rAF callbacks the page counted before reporting; under 1 means nothing painted. */
	framesDrawn: number;
	/** The shim route this process loaded; absent is read as `unreported` and refused. */
	shim?: ShimOriginReport;
	/** Probe-only native mark deltas in ns; present only on a gated probe run. */
	nativeMarks?: NativeMarks;
	/** Native origin placed on the process timeline, ms from process start. */
	nativeOriginOffsetMs?: number;
	conditions: RunConditions;
}

/** The measurements one run produced, before they are shaped into the record. */
export interface AppSampleInput {
	label: string;
	marks: Record<string, number>;
	cpuMarks?: Record<string, CpuMark>;
	totalMs: number;
	painted: boolean;
	framesDrawn: number;
	shim: ShimOriginReport | undefined;
	nativeMarks?: NativeMarks;
	nativeOriginOffsetMs?: number;
	conditions: RunConditions;
}

export function appSample(input: AppSampleInput): AppSample {
	const { label, marks, cpuMarks, totalMs, painted, framesDrawn, shim, conditions } = input;
	return {
		label,
		mode: "app",
		marks,
		...(cpuMarks === undefined ? {} : { cpuMarks }),
		totalMs,
		afterSnapshotMs: totalMs - (marks.conditionsDone ?? 0),
		painted,
		framesDrawn,
		shim,
		...(input.nativeMarks === undefined ? {} : { nativeMarks: input.nativeMarks }),
		...(input.nativeOriginOffsetMs === undefined
			? {}
			: { nativeOriginOffsetMs: input.nativeOriginOffsetMs }),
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
