/**
 * The fixture's entry, exactly the shape a user's `main.ts` has: mount one plugin,
 * listen for `ready`, then `await app.run()`. The `startup` plugin is what the probe
 * page calls after its first frame, and `probe.ts` hands the anchors to the driver.
 *
 * A compiled arm has no driver around it, so with `CRUST_STARTUP_OUT` set this entry
 * takes the same conditions snapshot the dev drivers take, writes the same sample
 * shape itself and exits. Both arms run this one file, and the writer runs only after
 * the first frame, so the measured path is identical. The sample carries both origins:
 * first frame from process start, and first frame from after the snapshot, so the
 * harness rows every arm pays can be removed from a comparison instead of landing on
 * one side of it.
 */
import { writeFileSync } from "node:fs";
import { app, definePlugin } from "crust";
import { testingSpace } from "../../../../src/plugins/space-policy.ts";
import { shim } from "../../../../src/platform/darwin/shim-instance.ts";
import { shimOrigin } from "../../../../src/platform/darwin/shim-loader.ts";
import { snapshot } from "../../conditions.ts";
import { mark, occlusionViews, probeCpuMarks, probeMarks, report } from "./probe.ts";
import { disableProbeOcclusion, restoreProbeOcclusion } from "./probe-occlusion.ts";
import {
	firstFrameTimeoutMessage,
	firstFrameWaitMs,
	wakeOffActiveSpaceWindows,
} from "./probe-space.ts";
import {
	FIRST_FRAME_REPORT_MARK,
	nativeMarkRecord,
	nativeMarksEnabled,
	type NativeMarks,
	paintedFrames,
} from "../../startup-app-sample.ts";

async function main(): Promise<void> {
	const shippedOut = process.env.CRUST_STARTUP_OUT;
	// Native marks ride the occlusion probe gate: this entry writes a sample
	// only under CRUST_STARTUP_OUT, and both launcher flags must also be set.
	// The C side checks the same pair in launch env; enabling here is only
	// asked for after the report, when the shim is already loaded, so the
	// measured path never loads it early.
	const nativeProbe = shippedOut !== undefined && nativeMarksEnabled();
	let nativeCalibration: { epochMs: number; nativeDeltaNs: number } | undefined;
	// This arm's first line, the earliest point its own code runs, like the drivers.
	if (shippedOut !== undefined) mark("entryFirstLine");

	mark("entryRan");

	app.use(
		definePlugin({
			name: "startup",
			commands: {
				report: ({ json }: { json: string }) => {
					mark("reportAt");
					if (nativeProbe) {
						try {
							const symbols = shim().symbols;
							symbols.shim_startup_enable();
							const deltaNs = Number(
								symbols.shim_startup_mark_now(FIRST_FRAME_REPORT_MARK) ?? -1,
							);
							if (deltaNs >= 0) {
								nativeCalibration = {
									epochMs: performance.timeOrigin + performance.now(),
									nativeDeltaNs: deltaNs,
								};
							}
						} catch {
							// Probe only: the millisecond marks below still stand alone.
						}
					}
					report.resolve(JSON.parse(json) as Record<string, number>);
					return { written: true };
				},
			},
		}),
	);

	app.on("ready", () => mark("readyEvent"));

	// The conditions snapshot stays at the entry, never in front of the launch. Awaiting it
	// here resolved this entry's promise with `app.started` still false, so `startApp` ran its
	// fallback mount ahead of AppKit, a shape no scaffold app has: every template reaches
	// `await app.run()` with nothing awaited before it. Spawned here and awaited after the run,
	// the same subprocesses run beside the launch and the sample keeps the origin.
	const conditions = shippedOut === undefined ? undefined : snapshot();
	// Attached now, so a snapshot failure is never an unhandled rejection while the launch runs.
	conditions?.catch(() => undefined);
	if (shippedOut !== undefined) mark("conditionsDone");
	mark("runCalled");

	await app.run();
	mark("runReturned");
	await conditions;

	// Probe only, behind the launcher env flags (probe-occlusion.ts): this app never
	// activates, so with another app frontmost WebKit occludes the window and
	// suspends rAF. Occlusion detection off lets the window paint in place; the
	// shipped branch restores it after the report, the dev driver restores it too.
	// Occlusion only: the composited-bit prime is never sent on this path.
	for (const view of disableProbeOcclusion()) occlusionViews.push(view);
	if (occlusionViews.length > 0) mark("occlusionDisabled");

	// A window created off every display's current Space stays suspended even with
	// occlusion detection off: `moveToActiveSpace` does not rescue a never-activated
	// app's window (measured 2026-12-09, it keeps its creation Space through every
	// re-send tried). Ordering out and back in re-evaluates WebKit visibility
	// without placing the window on a shown Space or activating the app, so the
	// page paints offscreen. The Space arm is exempt: its window is off the active
	// Space on purpose and paints through the harness hold instead.
	const offActiveSpace = testingSpace() !== "own" && wakeOffActiveSpaceWindows();
	if (offActiveSpace) mark("windowOffActiveSpace");

	if (shippedOut !== undefined) {
		const anchors = await Promise.race([
			report.promise,
			new Promise<never>((_, reject) =>
				setTimeout(
					() => reject(new Error(firstFrameTimeoutMessage(offActiveSpace))),
					firstFrameWaitMs(offActiveSpace),
				),
			),
		]).finally(() => restoreProbeOcclusion(occlusionViews));
		const framesDrawn = paintedFrames(anchors);
		const processStart = Date.now() - process.uptime() * 1000;
		const stamps = probeMarks();
		const marks: Record<string, number> = { processStart: 0 };
		for (const [name, at] of Object.entries({ ...stamps, ...anchors })) {
			// framesDrawn is a count, not a stamp: it rides beside the marks, not in them.
			if (name !== "framesDrawn") marks[name] = at - processStart;
		}
		const totalMs = (anchors.firstRafAt ?? 0) - processStart;
		const afterSnapshotMs = (anchors.firstRafAt ?? 0) - (stamps.conditionsDone ?? processStart);
		let nativeMarks: NativeMarks | undefined;
		let nativeOriginOffsetMs: number | undefined;
		if (nativeProbe) {
			try {
				const symbols = shim().symbols;
				const record = nativeMarkRecord((index) =>
					Number(symbols.shim_startup_mark_ns(index) ?? -1),
				);
				if (Object.keys(record).length > 0) nativeMarks = record;
			} catch {
				// Probe only, as above.
			}
			if (nativeCalibration !== undefined) {
				nativeOriginOffsetMs =
					nativeCalibration.epochMs -
					nativeCalibration.nativeDeltaNs / 1_000_000 -
					processStart;
			}
		}
		writeFileSync(
			shippedOut,
			`${JSON.stringify({
				label: process.env.CRUST_STARTUP_LABEL ?? "shipped",
				mode: "app-shipped",
				marks,
				cpuMarks: probeCpuMarks(),
				totalMs,
				afterSnapshotMs,
				painted: framesDrawn >= 1,
				framesDrawn,
				app: process.execPath,
				shim: shimOrigin(),
				...(nativeMarks === undefined ? {} : { nativeMarks }),
				...(nativeOriginOffsetMs === undefined ? {} : { nativeOriginOffsetMs }),
			})}\n`,
		);
		process.exit(anchors.firstRafAt === undefined ? 1 : 0);
	}
}

// No top-level await: `bun build --compile --bytecode` refuses it, and this entry is the
// shipped-arm fixture the budget measures. The awaits keep their order inside `main`, and
// the snapshot still sits at the first line after module evaluation.
main().catch((error: unknown) => {
	console.error(error);
	process.exit(1);
});
