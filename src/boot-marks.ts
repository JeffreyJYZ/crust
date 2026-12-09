/**
 * The dynamically loaded half of the probe boot marks: `boot-marks-lazy.ts`
 * imports this module on the first enabled mark, so a gate-off shipped launch
 * never evaluates it or the rusage reader it pulls in. It holds no records of
 * its own; the lazy stub owns them and calls `bootCpuStamp` for the CPU side
 * of each stamp.
 */
import { type CpuMark, selfCpuMark } from "./cli/perf/cpu-rusage.ts";

/** This process's rusage counters right now, or undefined where libproc cannot answer. */
export function bootCpuStamp(): CpuMark | undefined {
	return selfCpuMark();
}
