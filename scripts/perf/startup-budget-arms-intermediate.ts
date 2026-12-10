/**
 * The intermediate startup arms between the bare floor and the app arm,
 * and the segment arithmetic that bisects their distance. All run the
 * existing bare driver (`startup-bare.ts`), so launch, priming, conditions
 * snapshot, marks parsing and paint detection are the floor's own path: the
 * only difference webview-only adds over the floor is a name in the chain,
 * because the floor already creates a WKWebView and paints an inline page,
 * the only difference bridge-static adds over webview-only is the bridge
 * HTTP server and the localhost transport serving that same page, and the
 * only difference bridge-primed adds over bridge-static is crust's
 * configuration (user scripts and the primed scheme handler).
 */
import type { BudgetArm } from "./startup-budget-arms.ts";
import { PAGE } from "./startup-bare-arms.ts";
import { type ArmRun, percentile } from "./startup-budget-summary.ts";

/**
 * The one HTML source every intermediate arm loads: inline via
 * `loadHTMLString` in webview-only, served as `index.html` by the bridge in
 * bridge-static and bridge-primed. One constant, so transport, then
 * configuration, are the only differences.
 */
export const INTERMEDIATE_PAGE: string = PAGE;

export type IntermediateArm = "webview-only" | "bridge-static" | "bridge-primed";

interface IntermediateArmSpec {
	driver: string;
	extra: readonly string[];
}

/**
 * Driver specs shaped like `BUDGET_ARMS` entries in `startup-budget-arms.ts`:
 * both launch the bare driver single-shot, named by `--arm`, so `measureArm`
 * reaches them through the same child-process path as `bare` and `platform`.
 */
export const INTERMEDIATE_ARM_SPECS: Record<IntermediateArm, IntermediateArmSpec> = {
	"webview-only": { driver: "startup-bare.ts", extra: ["--arm", "webview-only"] },
	"bridge-static": { driver: "startup-bare.ts", extra: ["--arm", "bridge-static"] },
	"bridge-primed": { driver: "startup-bare.ts", extra: ["--arm", "bridge-primed"] },
};

/** The segment chain, floor to app: each adjacent pair is one named delta. */
export const SEGMENT_CHAIN = [
	"bare",
	"webview-only",
	"bridge-static",
	"bridge-primed",
	"app",
] as const;

/** One bisected segment: both arm medians, the paired delta, and the run load. */
export interface SegmentDelta {
	name: "floor-to-webview" | "webview-to-bridge" | "bridge-to-primed" | "primed-to-app";
	from: BudgetArm;
	to: BudgetArm;
	fromP50: number;
	toP50: number;
	/** p50 of the per-round paired differences, the same rule `summarize` uses. */
	deltaP50: number;
	load: number;
}

const SEGMENT_NAMES = [
	"floor-to-webview",
	"webview-to-bridge",
	"bridge-to-primed",
	"primed-to-app",
] as const;

/**
 * The segment deltas across `SEGMENT_CHAIN`, paired round by round so
 * machine drift shared by two adjacent arms cancels, exactly as the app
 * overhead over bare is paired. A missing or unpaired arm is a named error,
 * never a silently shorter chain.
 */
export function segmentDeltas(
	samples: Readonly<Partial<Record<BudgetArm, readonly ArmRun[]>>>,
	load: number,
): SegmentDelta[] {
	const reported = Math.round(load * 100) / 100;
	return SEGMENT_NAMES.map((name, index) => {
		const from = SEGMENT_CHAIN[index] ?? "bare";
		const to = SEGMENT_CHAIN[index + 1] ?? "app";
		const fromRuns = samples[from];
		const toRuns = samples[to];
		if (fromRuns === undefined || toRuns === undefined || fromRuns.length !== toRuns.length) {
			throw new RangeError(
				`segment ${name} needs paired samples: ${from} ${fromRuns?.length ?? 0}, ${to} ${toRuns?.length ?? 0}`,
			);
		}
		const paired = toRuns.map((run, round) => run.totalMs - (fromRuns[round]?.totalMs ?? 0));
		return {
			name,
			from,
			to,
			fromP50: percentile(
				fromRuns.map((run) => run.totalMs),
				0.5,
			),
			toP50: percentile(
				toRuns.map((run) => run.totalMs),
				0.5,
			),
			deltaP50: percentile(paired, 0.5),
			load: reported,
		};
	});
}

/** The segment lines the budget prints next to the app overhead, each carrying its medians and load. */
export function segmentLines(segments: readonly SegmentDelta[]): string[] {
	return segments.map(
		(segment) =>
			`startup-budget: segment ${segment.name} ${segment.from} p50 ${segment.fromP50} ms -> ` +
			`${segment.to} p50 ${segment.toP50} ms, delta ${segment.deltaP50} ms, load ${segment.load}`,
	);
}

/** The marks that define one arm's span: its own first line and the point the span starts. */
export type SpanMark = NonNullable<ArmRun["span"]>;

/**
 * One arm's span from its sample marks. The drivers open the span at `conditionsDone`, after
 * their own first line and with the conditions snapshot already spawned beside the launch; the
 * app arm does the same at its entry. A sample that recorded neither mark has no span.
 */
export function spanOf(marks: Record<string, number> | undefined): SpanMark | undefined {
	if (marks === undefined) return undefined;
	const firstMarkName = marks.entryFirstLine === undefined ? "firstLine" : "entryFirstLine";
	const firstMark = marks[firstMarkName];
	const spanStart = marks.conditionsDone;
	if (firstMark === undefined || spanStart === undefined) return undefined;
	return { firstMark, firstMarkName, spanStart };
}

/**
 * One evidence line per arm: its own first line, its span start and the work between them, so a
 * reader can see every arm's span begin at the same kind of point instead of trusting it does.
 */
export function spanLines(runs: Readonly<Partial<Record<BudgetArm, readonly ArmRun[]>>>): string[] {
	const round = (value: number): number => Math.round(value * 100) / 100;
	const order: readonly BudgetArm[] = [...SEGMENT_CHAIN, "platform"];
	return order.flatMap((arm) => {
		const spans = (runs[arm] ?? []).flatMap((run) => (run.span === undefined ? [] : [run.span]));
		if (spans.length === 0) return [];
		const first = percentile(
			spans.map((span) => span.firstMark),
			0.5,
		);
		const start = percentile(
			spans.map((span) => span.spanStart),
			0.5,
		);
		const name = spans[0]?.firstMarkName ?? "firstLine";
		return [
			`startup-budget: span ${arm} ${name} ${round(first)} ms -> conditionsDone ` +
				`${round(start)} ms, pre-launch ${round(start - first)} ms, n ${spans.length}`,
		];
	});
}
