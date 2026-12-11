/**
 * The arm driver for the startup-budget validity experiment: startup-app.ts's shape,
 * with the arm choosing the window's Space and whether the harness hold is taken.
 *
 *   own-hold              today's arm: testing.space "own", hold after startApp
 *   current-offscreen-hold no Space, window at negative coordinates, same hold
 *   current-visible       no Space, window at its normal position, no hold
 *
 * One arm per process; startup-valid.ts drives the paired rounds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { mark, probeMarks, report } from "./fixtures/startup-app/probe.ts";

process.env.CRUST_TEST = "1";

const processStart =
	Date.now() - (typeof process.uptime === "function" ? process.uptime() * 1000 : 0);
mark("firstLine");
const root = resolve(import.meta.dir, "../..");
const fixture = join(root, "scripts/perf/fixtures/startup-app");

export type Arm = "own-hold" | "current-offscreen-hold" | "current-visible";
const ARMS: readonly Arm[] = ["own-hold", "current-offscreen-hold", "current-visible"];

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

async function waitForReport(): Promise<Record<string, number>> {
	const timeout = sleep(20_000).then(() => {
		throw new Error("no first-frame report within 20000 ms");
	});
	return await Promise.race([report.promise, timeout]);
}

/** Wrap window creation so one window's cost, and the Space placement inside it, are separable. */
async function patchWindow(offscreen: boolean): Promise<void> {
	const { DarwinPlatform } = await import("../../src/platform/darwin/platform.ts");
	const { windowStateSends } = await import("../../src/platform/darwin/window-state.ts");
	const real = DarwinPlatform.prototype.createWindow;
	DarwinPlatform.prototype.createWindow = function (options) {
		mark("createStart");
		const handle = real.call(this, options);
		mark("createEnd");
		if (offscreen) {
			const win = this.nativeWindow(String(options.label));
			if (win !== undefined) {
				windowStateSends.setFrame(win, {
					...windowStateSends.frame(win),
					x: -2600,
					y: -2600,
				});
				mark("moved");
			}
		}
		return handle;
	};
}

export async function measure(arm: Arm, label: string, out: string): Promise<number> {
	if (process.platform !== "darwin") {
		console.log("startup-valid-probe: FAIL needs macOS/WebKit");
		return 1;
	}
	if (!ARMS.includes(arm)) {
		console.log(`startup-valid-probe: FAIL unknown arm ${arm}`);
		return 1;
	}
	const { snapshot, runConditions } = await import("./conditions.ts");
	const start = await snapshot();
	mark("conditionsDone");
	await patchWindow(arm === "current-offscreen-hold");

	process.chdir(fixture);
	const base = {
		app: {
			id: "land.jyz.startup-app-arm",
			name: "Startup app arm",
			version: "0.1.0",
			activate: "never" as const,
		},
		windows: [{ label: "main", url: "/", width: 240, height: 160, title: "Startup app arm" }],
		singleInstance: { id: "land.jyz.startup-app-arm.probe" },
	};
	const config =
		arm === "own-hold"
			? { ...base, testing: { activation: "never" as const, space: "own" as const } }
			: { ...base, testing: { activation: "never" as const } };

	let anchors: Record<string, number>;
	try {
		const { startApp } = await import("../../src/runtime.ts");
		await startApp({ config, root: join(fixture, "public") });
		mark("startAppReturned");
		if (arm !== "current-visible") {
			// The same hold startup-app.ts takes: occlusion detection off plus the
			// composited bit, needed only while the window cannot paint on its own.
			const { testingPlugin } = await import("../../src/plugins/testing.ts");
			const held = await testingPlugin.commands.hold({ label: "main", ttlMs: 30_000 });
			if (typeof held !== "object" || held.ok !== true) {
				throw new Error(`testing.hold refused: ${JSON.stringify(held)}`);
			}
			mark("held");
		}
		anchors = await waitForReport();
	} catch (error) {
		console.log(`startup-valid-probe: FAIL ${error instanceof Error ? error.message : error}`);
		return 1;
	}
	const end = await snapshot();
	const marks: Record<string, number> = { processStart: 0 };
	for (const [name, at] of Object.entries({ ...probeMarks(), ...anchors })) {
		marks[name] = at - processStart;
	}
	const record = {
		label,
		arm,
		marks,
		totalMs: (anchors.firstRafAt ?? 0) - processStart,
		painted: anchors.firstRafAt !== undefined,
		conditions: runConditions(start, end),
	};
	mkdirSync(out, { recursive: true });
	writeFileSync(join(out, `${label}.json`), `${JSON.stringify(record, null, 2)}\n`, "utf8");
	console.log(
		`startup-valid-probe ${label}/${arm}: ${record.totalMs} ms painted=${record.painted} ` +
			`load ${record.conditions.start.load.one.toFixed(2)} -> ${record.conditions.end.load.one.toFixed(2)}`,
	);
	return record.painted ? 0 : 1;
}

if (import.meta.main) {
	const cli = cac("startup-valid-probe");
	cli.command("measure", "run one arm once")
		.option("--arm <name>", ARMS.join(" | "), { default: "own-hold" })
		.option("--label <name>", "sample label", { default: "startup-valid" })
		.option("--out <dir>", "sample directory", { default: join(root, "docs/reviews/perf/startup") });
	cli.help();
	const parsed = cli.parse(["bun", "startup-valid-probe", ...process.argv.slice(2)], {
		run: false,
	});
	if (process.argv[2] !== "measure") {
		cli.outputHelp();
		process.exit(1);
	}
	const code = await measure(
		String(parsed.options.arm ?? "own-hold") as Arm,
		String(parsed.options.label ?? "startup-valid"),
		String(parsed.options.out ?? ""),
	);
	process.exit(code);
}
