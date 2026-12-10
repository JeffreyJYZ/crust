/**
 * Parent runner for the bare AppKit first-frame probe.
 *   bun scripts/perf/gpu/appkit/runner.ts --rounds 20
 * One round spawns build/appkit-ff once per mode, interleaved, and reads load before and after.
 * Offscreen windows only: nothing here activates or orders a window on screen.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cac } from "cac";
import { loadNow, makeLedger, rawClock } from "./load.ts";
import { bins, cpuAgainstWall, summarise } from "./report.ts";
import {
	MODES,
	type Mode,
	median,
	parseStamps,
	type Sample,
} from "./stamps.ts";

const here = import.meta.dir;
const binPath = join(here, "build", "appkit-ff");
const BINARY_NAME = "appkit-ff";
const ledger = makeLedger();

async function runOne(mode: Mode, load: number): Promise<Sample | undefined> {
	const tExec = rawClock();
	const proc = Bun.spawn([binPath, `--${mode}`], {
		stdout: "pipe",
		stderr: "pipe",
	});
	ledger.track(proc.pid);
	const [stdout, stderr] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	const code = await proc.exited;
	const stamps = parseStamps(stdout);
	if (code !== 0 || stamps === undefined) {
		console.log(
			`  ${mode}: exit=${code} stderr=${stderr.trim().split("\n")[0] ?? ""}`,
		);
		return undefined;
	}
	const ms = (delta: number): number => delta / 1e6;
	return {
		mode,
		execToMain: ms(stamps.mainNs - tExec),
		mainToFrame: ms(stamps.frameNs - stamps.mainNs),
		execToFrame: ms(stamps.frameNs - tExec),
		connect: ms(stamps.policyNs - stamps.mainNs),
		window: ms(stamps.orderNs - stamps.policyNs),
		draw: ms(stamps.frameNs - stamps.orderNs),
		cpuMs: ms(stamps.cpuNs),
		pixel: stamps.pixel,
		painted: stamps.painted,
		visible: stamps.visible,
		onscreen: stamps.onscreen,
		load,
	};
}

interface Round {
	round: number;
	startOne: number;
	endOne: number;
}

async function main(rounds: number): Promise<number> {
	if (process.platform !== "darwin") {
		console.log("runner: FAIL this probe is macOS only");
		return 1;
	}
	if (!existsSync(binPath)) {
		console.log(
			`runner: FAIL missing ${binPath}; run scripts/perf/gpu/appkit/build.sh`,
		);
		return 1;
	}
	process.on("exit", () => ledger.killAll());
	for (const signal of ["SIGINT", "SIGTERM"] as const)
		process.on(signal, () => {
			ledger.killAll();
			process.kill(process.pid, signal);
		});
	const top = Bun.spawnSync(["ps", "-Ao", "pcpu,args", "-r"], {
		stdout: "pipe",
	});
	const head = new TextDecoder()
		.decode(top.stdout)
		.split("\n")
		.slice(0, 4)
		.join("\n");
	console.log(`start load ${JSON.stringify(loadNow())}\nps head:\n${head}\n`);

	const samples: Sample[] = [];
	const roundsLog: Round[] = [];
	for (let round = 1; round <= rounds; round++) {
		const start = loadNow();
		const line: string[] = [];
		for (const mode of MODES) {
			const sample = await runOne(mode, start.one);
			if (sample === undefined) continue;
			samples.push(sample);
			line.push(`${mode} ${sample.execToFrame.toFixed(1)}`);
		}
		const end = loadNow();
		roundsLog.push({ round, startOne: start.one, endOne: end.one });
		const dirty = Math.max(start.one, end.one) > 2;
		console.log(
			`round ${String(round).padStart(2)} load ${start.one.toFixed(2)}->${end.one.toFixed(2)}` +
				`${dirty ? " CONTAMINATED" : ""}: ${line.join(" | ")}`,
		);
	}

	summarise(samples);
	bins(samples);
	cpuAgainstWall(samples);

	const painted = samples.filter((row) => row.mode !== "window-only");
	const paintedOk = painted.filter((row) => row.painted === 1).length;
	const pixels = new Set(painted.map((row) => row.pixel));
	const onscreen = samples.filter((row) => row.onscreen === 1).length;
	const visible = samples.filter((row) => row.visible === 1).length;
	const triplets = `${[...pixels].join(" ")}`;
	console.log(
		`\npainted ${paintedOk}/${painted.length} drawing runs, pixel triplets [${triplets}]`,
	);
	console.log(
		`isVisible ${visible}/${samples.length}, occlusion-visible ${onscreen}/${samples.length}`,
	);
	const high = roundsLog.map((row) => Math.max(row.startOne, row.endOne));
	const dirty = high.filter((value) => value > 2).length;
	console.log(
		`contaminated rounds ${dirty}/${roundsLog.length}, load p50 ${median(high).toFixed(2)} max ${Math.max(...high).toFixed(2)}`,
	);

	mkdirSync(join(here, "build"), { recursive: true });
	writeFileSync(
		join(here, "build", "last-run.json"),
		`${JSON.stringify({ binPath, rounds: roundsLog, samples }, null, 2)}\n`,
		"utf8",
	);

	const remaining = Bun.spawnSync(["pgrep", "-x", BINARY_NAME], {
		stdout: "pipe",
	});
	const leftover = new TextDecoder().decode(remaining.stdout).trim();
	console.log(
		`leftover ${BINARY_NAME} processes: ${leftover === "" ? "none" : leftover}`,
	);
	return leftover === "" ? 0 : 1;
}

const cli = cac("appkit-first-frame");
cli.command("", "run the interleaved rounds").option("--rounds <n>", "rounds", {
	default: 20,
});
const parsed = cli.parse(["bun", "runner", ...process.argv.slice(2)], {
	run: false,
});
const roundsArg = Number(parsed.options.rounds ?? 20);
if (!Number.isFinite(roundsArg) || roundsArg < 1) {
	console.log("runner: FAIL --rounds must be a positive integer");
	process.exitCode = 1;
} else {
	process.exitCode = await main(Math.floor(roundsArg));
}
