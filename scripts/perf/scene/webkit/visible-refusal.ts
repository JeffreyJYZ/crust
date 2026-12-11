/**
 * The refusal artifact for a visible run that stops before creating a window, kept out of the run
 * file so the measurement path stays readable. Writes the same JSON the finished run would, with
 * `row: null`, so a comparator reads "no measurement" rather than zero.
 */
import type { Conditions } from "../../../../src/cli/perf/conditions.ts";

export interface OcclusionRefusal {
	out: string;
	points: { width: number; height: number };
	spot: { x: number; y: number } | null;
	fraction: number | null;
	minFree: number;
	frontBefore: string;
	frontAfter: string;
	start: Conditions;
	end: Conditions;
	reason: string;
}

export async function writeOcclusionRefusal(input: OcclusionRefusal): Promise<void> {
	const payload = {
		at: new Date().toISOString(),
		stack: "webkit",
		refused: "occluded",
		window: { points: input.points, spot: input.spot },
		scan: { fraction: input.fraction, minFree: input.minFree },
		frontmost: { before: input.frontBefore, after: input.frontAfter },
		conditions: { start: input.start, end: input.end },
		row: null,
		failure: input.reason,
	};
	await Bun.write(input.out, `${JSON.stringify(payload, null, 2)}\n`);
}
