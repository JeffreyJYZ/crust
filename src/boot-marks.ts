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

/**
 * The deferred-mount experiment gate: the probe pair above plus
 * `CRUST_STARTUP_DEFER_MOUNT=1`, a variable no launcher sets today. A normal
 * launch, and a probe launch without the experiment variable, both join the
 * mount before `ready` exactly as before.
 */
export function mountJoinDeferred(env: Record<string, string | undefined> = process.env): boolean {
	return bootMarksEnabled(env) && env.CRUST_STARTUP_DEFER_MOUNT === "1";
}

/**
 * Run one mount task. With the experiment gate on, start it and return without
 * joining: the mount still runs from the same point (after the windows exist,
 * while the page loads) and stamps its marks, but `ready` no longer waits for
 * it, and a mount failure is named on stderr instead of failing the launch.
 * Page invokes that arrive meanwhile still wait in the bridge handler table
 * (`handlerWaitMs`), exactly as they already do while a mount is in flight.
 */
export async function joinMount(task: () => Promise<void>): Promise<void> {
	if (!mountJoinDeferred()) {
		await task();
		return;
	}
	bootMark("mountsJoinDeferred");
	task().catch((error: unknown) => {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup probe: deferred mount failed: ${why}`);
	});
}

/** Forget every recorded mark; tests only, so one test cannot leak marks into the next. */
export function clearBootMarks(): void {
	for (const name of Object.keys(marks)) delete marks[name];
	for (const name of Object.keys(cpuMarks)) delete cpuMarks[name];
}
