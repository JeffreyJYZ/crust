/**
 * Shared between the fixture entry and the arm driver, both in the same process, so
 * the page's anchors arrive without a file round trip: the entry resolves what the
 * driver awaits, and each stage stamp lands in one marks record.
 */

/** The page's anchors, resolved by the fixture's `startup.report` command. */
export const report = Promise.withResolvers<Record<string, number>>();

import { bootCpuMarks, bootMarks } from "../../../../src/boot-marks-lazy.ts";
import { selfCpuMark, type CpuMark } from "../../../../src/cli/perf/cpu-rusage.ts";

const marks: Record<string, number> = {};
const cpuMarks: Record<string, CpuMark> = {};

/** Stamp one stage in epoch ms, with this process's rusage at the same instant; `processStart` is subtracted when the sample is written. */
export function mark(name: string, at = Date.now()): void {
	marks[name] = at;
	const cpu = selfCpuMark();
	if (cpu !== undefined) cpuMarks[name] = cpu;
}

/**
 * Every mark's rusage reading so far, copied like `probeMarks`: the fixture's own marks
 * plus the runtime boot marks (`src/boot-marks-lazy.ts`), which the fixture cannot stamp itself
 * because the bridge, window and plugin-mount boundaries sit inside `app.run()`.
 */
export function probeCpuMarks(): Record<string, CpuMark> {
	return { ...bootCpuMarks(), ...cpuMarks };
}

/**
 * Webviews whose occlusion detection the entry disabled for the probe, in the
 * dev arm's shared process: the driver restores them once the wait settles. The
 * shipped entry restores its own copy before it writes the sample.
 */
export const occlusionViews: number[] = [];

/** Every stamp so far, copied so a later write cannot mutate a recorded sample; runtime boot marks ride along. */
export function probeMarks(): Record<string, number> {
	return { ...bootMarks(), ...marks };
}
