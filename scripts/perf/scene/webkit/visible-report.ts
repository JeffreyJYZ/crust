/**
 * Reporting half of the one visible run: writes the JSON, prints the interval table line, the
 * dropped/jank and latency counts, the focus outcome and the failure reason. Kept apart from the
 * measurement so each file has one responsibility and the window's `finally` stays readable.
 */
import type { Conditions } from "../../../../src/cli/perf/conditions.ts";

export interface VisibleFinish {
	front: boolean;
	lock: string;
	out: string;
	spot: { x: number; y: number };
	chosenFraction: number | null;
	afterFraction: number;
	ownFraction: number;
	occlusionState: number;
	visibleMs: number;
	frontBefore: string;
	frontAfter: string;
	frontRestored: string;
	frontDuring: string;
	focusTaken: boolean;
	startConditions: Conditions;
	endConditions: Conditions;
	row: Record<string, unknown> | null;
	failure: string | null;
	survivors: number[];
	childrenBefore: number;
	childrenAfter: number;
}

const fmt = (row: Record<string, unknown>, key: string): string =>
	String(row[key] ?? "n/a");

/** The fronted-run verdict: a covered or unlisted window means the intervals are throttled. */
export function assessFront(
	row: Record<string, unknown> | null,
	occlusionState: number,
	ownFraction: number,
): string | null {
	if (row?.visibility === "visible" && ownFraction >= 0.98) return null;
	return (
		"fronted window did not present: WindowServer uncovered fraction " +
		`${ownFraction.toFixed(2)} (ours above everything or absent), AppKit occlusionState ` +
		`${occlusionState}, page visibilityState ${String(row?.visibility)}. ` +
		"Intervals from a covered window are discarded."
	);
}

export async function finishVisible(input: VisibleFinish): Promise<number> {
	const payload = {
		at: new Date().toISOString(),
		stack: "webkit",
		window: {
			points: { width: 900, height: 600 },
			backing: [1800, 1200],
			spot: input.spot,
			ordered: input.front ? "front" : "back",
			activated: input.focusTaken,
		},
		lock: input.lock,
		frontmost: {
			before: input.frontBefore,
			during: input.frontDuring,
			after: input.frontAfter,
			restored: input.frontRestored,
		},
		focus: input.focusTaken
			? `focus taken, restored to ${input.frontRestored}`
			: `focus never taken, frontmost stayed ${input.frontDuring || input.frontAfter}`,
		visibility: {
			fractionBefore: input.chosenFraction,
			fractionAfter: input.afterFraction,
			ownUncoveredAfter: input.ownFraction,
			occlusionState: input.occlusionState,
		},
		osHop: "unmeasured",
		visibleMs: input.visibleMs,
		conditions: { start: input.startConditions, end: input.endConditions },
		row: input.row,
		failure: input.failure,
		processGate: {
			childrenBefore: input.childrenBefore,
			childrenAfter: input.childrenAfter,
			survivors: input.survivors,
		},
	};
	await Bun.write(input.out, `${JSON.stringify(payload, null, 2)}\n`);
	console.log(`visible: wrote ${input.out}`);
	if (input.row !== null) {
		console.log(
			`visible interval p50 ${fmt(input.row, "intervalP50")} p95 ` +
				`${fmt(input.row, "intervalP95")} p99 ${fmt(input.row, "intervalP99")} max ` +
				`${fmt(input.row, "intervalMax")} ms over ${fmt(input.row, "frames")} frames ` +
				`(${fmt(input.row, "seconds")} s, ${fmt(input.row, "fps")} fps)`,
		);
		console.log(
			`visible dropped ${fmt(input.row, "droppedOver60")} jank ` +
				`${fmt(input.row, "jankOver2x")} latency p50 ${fmt(input.row, "latencyP50")} p95 ` +
				`${fmt(input.row, "latencyP95")} max ${fmt(input.row, "latencyMax")} over ` +
				`${fmt(input.row, "latencySamples")} samples`,
		);
	}
	console.log(
		`visible: frontmost ${input.frontBefore} -> ${input.frontAfter} -> ` +
			`${input.frontRestored} ` +
			(input.focusTaken
				? "FOCUS TAKEN, RESTORED"
				: input.frontBefore === input.frontRestored
					? "UNCHANGED"
					: "RESTORED"),
	);
	console.log(
		`visible: fraction ${input.chosenFraction === null ? "n/a" : input.chosenFraction.toFixed(2)}` +
			` -> other-app ${input.afterFraction.toFixed(2)} ours ${input.ownFraction.toFixed(2)} occlusionState ${input.occlusionState} ` +
			`visible ${input.visibleMs.toFixed(0)} ms load ` +
			`${input.startConditions.load.one} -> ${input.endConditions.load.one}`,
	);
	if (input.failure !== null) console.log(`visible: FAIL ${input.failure}`);
	return input.failure === null ? 0 : 1;
}
