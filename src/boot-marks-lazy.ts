/**
 * The lazy half of the probe boot marks, and the only boot-mark code a shipped
 * app evaluates at boot: `src/app.ts`, `src/runtime-plugins.ts` and
 * `src/platform/darwin/appkit.ts` import `bootMark` from here statically. The
 * gate env pair is read once, lazily, on the first mark and cached for the
 * process life, so toggling the env mid-process cannot split one boot sample
 * into recorded and unrecorded halves, and a gate-off launch reads the env at
 * most once per mark site module and loads nothing. The first enabled mark
 * stamps the wall time synchronously here and dynamically imports
 * `./boot-marks.ts` once for the rusage reader, so neither that module nor
 * `cli/perf/cpu-rusage.ts` is evaluated in a gate-off launch. Marks taken
 * before the import resolves get their CPU stamp when it lands, in record
 * order. The marks exist for the startup CPU attribution
 * (`scripts/perf/startup-cpu-attribution.ts`): the fixture cannot stamp the
 * bridge, window and plugin-mount boundaries inside `app.run()` from its own
 * code, so the runtime stamps them here and the fixture merges them into its
 * sample.
 */
import type { CpuMark } from "./cli/perf/cpu-rusage.ts";

let gateOn: boolean | undefined;
let marks: Record<string, number> | undefined;
let cpuMarks: Record<string, CpuMark> | undefined;
let cpuStamp: (() => CpuMark | undefined) | undefined;
let cpuLoadStarted = false;
let cpuLoadFailed = false;

/** Both launcher flags, each exactly "1": an app config cannot carry either. */
export function bootMarksEnabled(env: Record<string, string | undefined> = process.env): boolean {
	return env.CRUST_STARTUP_PROBE_OCCLUSION === "1" && env.CRUST_TEST === "1";
}

function recordCpu(name: string): void {
	const cpu = cpuStamp?.();
	const record = (cpuMarks ??= {});
	if (cpu !== undefined && record[name] === undefined) record[name] = cpu;
}

/**
 * Stamp one boot boundary in epoch ms with this process's rusage; a no-op when
 * the gate is off. The wall stamp is synchronous; the CPU stamp loads its
 * reader on the first enabled mark and joins later marks as it lands.
 */
export function bootMark(name: string): void {
	gateOn ??= bootMarksEnabled();
	if (!gateOn) return;
	// First write wins: a second mount or run cannot silently replace the boot it measured.
	if ((marks ??= {})[name] === undefined) marks[name] = Date.now();
	cpuMarks ??= {};
	if (cpuStamp !== undefined) {
		recordCpu(name);
		return;
	}
	if (cpuLoadStarted || cpuLoadFailed) return;
	cpuLoadStarted = true;
	void import("./boot-marks.ts")
		.then((real) => {
			cpuStamp = real.bootCpuStamp;
			for (const pending of Object.keys(marks ?? {})) {
				if (cpuMarks?.[pending] === undefined) recordCpu(pending);
			}
		})
		.catch(() => {
			cpuLoadFailed = true;
		});
}

/** Every runtime boot mark so far, copied so a later write cannot mutate a recorded sample. */
export function bootMarks(): Record<string, number> {
	return { ...(marks ?? {}) };
}

/** Every runtime boot mark's rusage reading so far, copied like `bootMarks`. */
export function bootCpuMarks(): Record<string, CpuMark> {
	return { ...(cpuMarks ?? {}) };
}

/**
 * Forget every recorded mark and the cached gate: tests use it so one test
 * cannot leak marks, or a gate answer taken under different env, into the
 * next. A shipped process boots once, so nothing in production calls it; the
 * records it clears are bounded by the fixed set of mark names either way.
 */
export function clearBootMarks(): void {
	gateOn = undefined;
	marks = undefined;
	cpuMarks = undefined;
	cpuStamp = undefined;
	cpuLoadStarted = false;
	cpuLoadFailed = false;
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
