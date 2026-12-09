/**
 * The real-app arm of the startup budget: `startApp` with a real config file and
 * entry, the same path a user's app takes, measured to first frame like the bare
 * and platform arms. One arm per process, launched by startup-budget.ts.
 *
 * The fixture lives at `fixtures/startup-app/`: a minimal app whose page is the
 * same anchor page the platform arm loads, so the endpoint is comparable. Its
 * default config never activates the window, which is what a plain app pays; a
 * window created off every display's current Space is woken offscreen by the
 * fixture entry and refused by name inside the short grace when it stays silent
 * (see `probe-space.ts`). `--space` selects the probe-only Space arm instead,
 * where the window moves to a Space no display shows and the harness hold is
 * needed for it to paint.
 *
 *   bun scripts/perf/startup-app.ts measure --label startup-app-1
 *   bun scripts/perf/startup-app.ts measure --space --label startup-app-space-1
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cac } from "cac";
import type { ShimOriginReport } from "../../src/platform/darwin/shim-loader.ts";
import { runConditions, snapshot } from "./conditions.ts";
import {
	mark,
	occlusionViews,
	probeCpuMarks,
	probeMarks,
	report,
} from "./fixtures/startup-app/probe.ts";
import { restoreProbeOcclusion } from "./fixtures/startup-app/probe-occlusion.ts";
import {
	firstFrameTimeoutMessage,
	firstFrameWaitMs,
	probeWindowSpace,
} from "./fixtures/startup-app/probe-space.ts";
import { appSample, paintedFrames } from "./startup-app-sample.ts";

// The testing adapter is installed only behind this gate, and the core plugin set is
// read at import time, so it must be set before the runtime is imported below.
process.env.CRUST_TEST = "1";
// The fixture entry's occlusion disable travels with the testing gate: launcher
// env only, set here in-process and by the shipped launchers, never by config.
process.env.CRUST_STARTUP_PROBE_OCCLUSION = "1";

const processStart =
	Date.now() - (typeof process.uptime === "function" ? process.uptime() * 1000 : 0);
mark("firstLine");
const root = resolve(import.meta.dir, "../..");
const fixture = join(root, "scripts/perf/fixtures/startup-app");
const samples = join(root, "docs/reviews/perf/startup");

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * One anchors round trip: the page reports after its first rAF, or this names the miss.
 * Off the active Space the wait is the short grace (`probe-space.ts`): the fixture
 * entry wakes the window at creation, the measured report lands within a poll of
 * that, and a page still silent at the grace is unmeasurable in that desktop state,
 * so the arm refuses by that name instead of waiting out the full deadline.
 */
async function waitForReport(offActiveSpace: boolean): Promise<Record<string, number>> {
	const timeout = sleep(firstFrameWaitMs(offActiveSpace)).then(() => {
		throw new Error(firstFrameTimeoutMessage(offActiveSpace));
	});
	return await Promise.race([report.promise, timeout]);
}

/**
 * Whether the window is off the active Space, resolved at the wait. This driver
 * resumes before the fixture entry creates its window (measured 2026-12-09: the
 * first read sees no app windows at all), so an `unknown` read polls briefly; the
 * entry's own wake mark settles it the moment the entry has read the window
 * itself. A window proven on a shown Space settles `on` at once, and a state
 * still unknown after the poll keeps the full deadline, the old behaviour.
 */
async function resolveOffActiveSpace(): Promise<boolean> {
	for (let i = 0; i < 40; i += 1) {
		if (probeMarks().windowOffActiveSpace !== undefined) return true;
		const state = probeWindowSpace();
		if (state === "off") return true;
		if (state === "on") return false;
		await sleep(25);
	}
	return probeMarks().windowOffActiveSpace !== undefined;
}

export async function measure(label: string, space = false): Promise<number> {
	if (process.platform !== "darwin") {
		console.log("startup-app: FAIL needs macOS/WebKit");
		return 1;
	}
	if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(label)) {
		console.log(`startup-app: FAIL bad label ${label}`);
		return 1;
	}
	const start = await snapshot();
	mark("conditionsDone");
	// The fixture is a real project: run from its directory so the default entry
	// resolution and the `public/` frontend root are the ones a user gets.
	process.chdir(fixture);
	let anchors: Record<string, number>;
	let framesDrawn = 0;
	let shim: ShimOriginReport | undefined;
	try {
		const { startApp } = await import("../../src/runtime.ts");
		mark("runtimeImported");
		await startApp({
			configPath: space ? "crust.space.config.ts" : "crust.config.ts",
		});
		mark("startAppReturned");
		const { shimOrigin } = await import("../../src/platform/darwin/shim-loader.ts");
		shim = shimOrigin();
		mark("shimRead");
		if (space) {
			// The window is on a Space no display shows, so WebKit suspends rAF until
			// the harness-only hold disables occlusion detection and sets the composited
			// bit. The registered `testing` plugin is this same singleton, with the
			// adapter the runtime installed; the public barrel does not export it.
			const { testingPlugin } = await import("../../src/plugins/testing.ts");
			const held = await testingPlugin.commands.hold({ label: "main", ttlMs: 30_000 });
			if (typeof held !== "object" || held.ok !== true) {
				throw new Error(`testing.hold refused: ${JSON.stringify(held)}`);
			}
			mark("held");
		}
		try {
			// The Space arm is off the active Space on purpose and paints through the
			// hold above, so only the default arm takes the short off-Space grace.
			const offActiveSpace = !space && (await resolveOffActiveSpace());
			anchors = await waitForReport(offActiveSpace);
			// A suspended window reports nothing or zero frames; either refuses here,
			// before any sample is written, instead of timing a fast start.
			framesDrawn = paintedFrames(anchors);
		} finally {
			// The entry disabled occlusion detection in this process; restore WebKit's default.
			restoreProbeOcclusion(occlusionViews);
		}
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.log(`startup-app: FAIL ${why}`);
		return 1;
	}
	const end = await snapshot();
	const marks: Record<string, number> = { processStart: 0 };
	for (const [name, at] of Object.entries({ ...probeMarks(), ...anchors })) {
		// framesDrawn is a count, not a stamp: it rides beside the marks, not in them.
		if (name !== "framesDrawn") marks[name] = at - processStart;
	}
	const totalMs = (anchors.firstRafAt ?? 0) - processStart;
	const record = appSample({
		label,
		marks,
		cpuMarks: probeCpuMarks(),
		totalMs,
		painted: framesDrawn >= 1,
		framesDrawn,
		shim,
		conditions: runConditions(start, end),
	});
	mkdirSync(samples, { recursive: true });
	writeFileSync(join(samples, `${label}.json`), `${JSON.stringify(record, null, 2)}\n`, "utf8");
	console.log(
		`startup-app ${label}: ${record.totalMs} ms painted=${record.painted} ` +
			`contaminated=${record.conditions.contaminated} ` +
			`load ${record.conditions.start.load.one.toFixed(2)}` +
			` -> ${record.conditions.end.load.one.toFixed(2)}`,
	);
	return record.painted ? 0 : 1;
}

if (import.meta.main) {
	const cli = cac("startup-app");
	cli.command("measure", "run the real-app arm once")
		.option("--label <name>", "sample label", { default: "startup-app" })
		.option("--space", "place the window on its own Space and take the harness hold");
	cli.help();
	const parsed = cli.parse(["bun", "startup-app", ...process.argv.slice(2)], { run: false });
	if (process.argv[2] !== "measure") {
		cli.outputHelp();
		process.exit(1);
	}
	const code = await measure(
		String(parsed.options.label ?? "startup-app"),
		parsed.options.space === true,
	);
	// The app's pump and bridge keep the event loop alive by design; the sample is
	// already on disk, and the exit hook releases the single-instance lock.
	process.exit(code);
}
