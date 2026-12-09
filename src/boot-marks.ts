/**
 * Probe-only boot marks inside the runtime, for the startup CPU attribution
 * (`scripts/perf/startup-cpu-attribution.ts`): the fixture cannot stamp the
 * bridge, window and plugin-mount boundaries inside `app.run()` from its own
 * code, so the runtime stamps them here and the fixture merges them into its
 * sample. The gate is the existing probe pair, both launcher env flags exactly
 * "1" (`CRUST_STARTUP_PROBE_OCCLUSION` and `CRUST_TEST`, the same pair that
 * gates the occlusion probe and the native marks): a normal app launch carries
 * neither, so `bootMark` is two env reads and returns, with no record, no
 * dlopen and no behaviour change. Each recorded mark carries the wall time and
 * this process's rusage at the same instant, from `cli/perf/cpu-rusage.ts`.
 */
import { type CpuMark, selfCpuMark } from "./cli/perf/cpu-rusage.ts";

const marks: Record<string, number> = {};
const cpuMarks: Record<string, CpuMark> = {};

/** Both launcher flags, each exactly "1": an app config cannot carry either. */
export function bootMarksEnabled(env: Record<string, string | undefined> = process.env): boolean {
	return env.CRUST_STARTUP_PROBE_OCCLUSION === "1" && env.CRUST_TEST === "1";
}

/** Stamp one boot boundary in epoch ms with this process's rusage; a no-op when the gate is off. */
export function bootMark(name: string): void {
	if (!bootMarksEnabled()) return;
	marks[name] = Date.now();
	const cpu = selfCpuMark();
	if (cpu !== undefined) cpuMarks[name] = cpu;
}

/** Every runtime boot mark so far, copied so a later write cannot mutate a recorded sample. */
export function bootMarks(): Record<string, number> {
	return { ...marks };
}

/** Every runtime boot mark's rusage reading so far, copied like `bootMarks`. */
export function bootCpuMarks(): Record<string, CpuMark> {
	return { ...cpuMarks };
}

/** Forget every recorded mark; tests only, so one test cannot leak marks into the next. */
export function clearBootMarks(): void {
	for (const name of Object.keys(marks)) delete marks[name];
	for (const name of Object.keys(cpuMarks)) delete cpuMarks[name];
}
