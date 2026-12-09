/**
 * The 2x2 startup-pump A/B: first-tick deferral (`CRUST_DEFER_FIRST_PUMP_TICK`) crossed with
 * the boot-phase fast interval (`CRUST_FAST_BOOT_PUMP`), one compiled app binary, env per
 * launch, cells rotated every round so position cannot masquerade as a winner. The deferral
 * verdict reads native-mark order (`firstPumpEntered` after `loadRequestIssued`); the cadence
 * verdict reads the app total and after-snapshot totals falling, not marks merely shifting.
 *
 * Refuses with exit 2 and no verdict when load is over the ceiling at the start or at any
 * single launch, when an inherited dial or ceiling env value is misspelled, when a launch
 * produces no sample, or when any sample lacks a required mark, rode the 100 ms fallback,
 * or took a path other than the platform `createWindow` one: each measured the wrong thing.
 * Pump segments whose endpoints are the treatment are dropped; the header says why. Warm-ups too.
 *
 *   probe-run bun scripts/perf/startup-pump-ab.ts [--rounds 8] [--keep <dir>]
 */
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import {
	firstPumpAfterLoad,
	missingSampleRefusal,
	type PumpCell,
	SEGMENTS,
	SEGMENT_HEADER,
	segmentMs,
	validateSample,
} from "./startup-pump-ab-check.ts";
import { envRefusal, loadCeiling, loadRefusal, REFUSED_EXIT } from "./startup-pump-ab-env.ts";
import { buildAppArm, measureArm, NoSampleError } from "./startup-budget-arms.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";

const CELLS: readonly PumpCell[] = [
	{ name: "control", defer: false, fast: false },
	{ name: "defer", defer: true, fast: false },
	{ name: "fast", defer: false, fast: true },
	{ name: "both", defer: true, fast: true },
];

interface Sample {
	totalMs: number;
	afterSnapshotMs: number;
	marks?: Record<string, number>;
	nativeMarks?: Record<string, number>;
}

function frontmost(): string {
	const run = Bun.spawnSync([
		"osascript",
		"-e",
		'tell application "System Events" to get name of first process whose frontmost is true',
	]);
	return run.stdout.toString().trim() || "unknown";
}

function p50(values: number[]): number | undefined {
	if (values.length === 0) return undefined;
	const sorted = [...values].sort((a, b) => a - b);
	return sorted[Math.floor(sorted.length / 2)];
}

function fmt(value: number | undefined): string {
	return value === undefined ? "absent" : value.toFixed(1);
}

function applyEnv(cell: PumpCell): void {
	if (cell.defer) process.env.CRUST_DEFER_FIRST_PUMP_TICK = "1";
	else delete process.env.CRUST_DEFER_FIRST_PUMP_TICK;
	if (cell.fast) process.env.CRUST_FAST_BOOT_PUMP = "1";
	else delete process.env.CRUST_FAST_BOOT_PUMP;
}

let seq = 0;

async function launchOnce(
	cell: PumpCell,
	stamp: string,
	keepDir: string,
	warmup: boolean,
	ceiling: number,
	launchLoads: number[],
): Promise<Sample> {
	seq++;
	const label = `startup-pump-ab-${cell.name}-${stamp}-${seq}`;
	const where = `cell=${cell.name} seq=${seq} warmup=${warmup} label=${label}`;
	applyEnv(cell);
	const load = loadavg()[0] ?? 0;
	launchLoads.push(load);
	const overCeiling = loadRefusal(load, ceiling, where);
	if (overCeiling !== undefined) throw new Error(overCeiling);
	console.log(
		`launch seq=${seq} cell=${cell.name} warmup=${warmup} load=${load.toFixed(2)} frontmost.before=${frontmost()}`,
	);
	let sample: Sample;
	try {
		sample = await measureArm("app", label, stamp, "bare-launch", { keepDir, warmup });
	} catch (error) {
		if (error instanceof NoSampleError)
			throw new Error(missingSampleRefusal(where, cell.name, error));
		throw error;
	}
	const refused = validateSample(cell, sample, where);
	if (refused !== undefined) throw new Error(refused);
	console.log(
		`  totalMs=${sample.totalMs.toFixed(1)} afterSnapshotMs=${sample.afterSnapshotMs.toFixed(1)} frontmost.after=${frontmost()}`,
	);
	return sample;
}

async function main(rounds: number, keep: string): Promise<number> {
	const envBad = envRefusal(process.env);
	if (envBad !== undefined) {
		console.log(envBad);
		return REFUSED_EXIT;
	}
	const ceiling = loadCeiling(process.env);
	const root = resolve(import.meta.dir, "../..");
	const keepDir = keep || join(tmpdir(), `crust-pump-ab-${Date.now().toString(36)}`);
	const startLoad = loadavg()[0] ?? 0;
	console.log(`load.start=${startLoad.toFixed(2)} ceiling=${ceiling} frontmost=${frontmost()}`);
	const startOver = loadRefusal(startLoad, ceiling, "start");
	if (startOver !== undefined) {
		console.log(startOver);
		return REFUSED_EXIT;
	}
	const prebuilt = await ensurePrebuiltShim(root);
	console.log(`shim=${prebuilt.path} built=${prebuilt.built}`);
	await buildAppArm(prebuilt.path);
	console.log("app arm built");
	const stamp = Date.now().toString(36);
	const launchLoads: number[] = [];
	const byCell = new Map<string, Sample[]>(CELLS.map((cell) => [cell.name, []]));
	const byRound: Sample[][] = [];
	try {
		for (const cell of CELLS)
			await launchOnce(cell, stamp, keepDir, true, ceiling, launchLoads);
		for (let round = 0; round < rounds; round++) {
			const order = [
				...CELLS.slice(round % CELLS.length),
				...CELLS.slice(0, round % CELLS.length),
			];
			const row: Sample[] = [];
			for (const cell of order) {
				const sample = await launchOnce(cell, stamp, keepDir, false, ceiling, launchLoads);
				byCell.get(cell.name)?.push(sample);
				row[CELLS.indexOf(cell)] = sample;
			}
			byRound.push(row);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (!message.includes("startup-pump-ab: REFUSED")) throw error;
		console.log(message);
		return REFUSED_EXIT;
	}
	const controlRound = byRound.map((row) => row[0]?.totalMs ?? Number.NaN);
	console.log(SEGMENT_HEADER);
	for (const cell of CELLS) {
		const samples = byCell.get(cell.name) ?? [];
		const paired = samples.map(
			(sample, index) => sample.totalMs - (controlRound[index] ?? Number.NaN),
		);
		const afterLoad = samples.filter((sample) => firstPumpAfterLoad(sample)).length;
		console.log(
			`cell=${cell.name} n=${samples.length} totalP50=${fmt(p50(samples.map((s) => s.totalMs)))} ` +
				`afterSnapshotP50=${fmt(p50(samples.map((s) => s.afterSnapshotMs)))} ` +
				`pairedVsControlP50=${fmt(p50(paired))} firstPumpAfterLoad=${afterLoad}/${samples.length}`,
		);
		for (const [from, to] of SEGMENTS) {
			console.log(
				`  seg ${cell.name} ${from}->${to} p50Ms=${fmt(p50(samples.map((s) => segmentMs(s, from, to)).filter((v): v is number => v !== undefined)))}`,
			);
		}
	}
	const endLoad = loadavg()[0] ?? 0;
	console.log(`load.end=${endLoad.toFixed(2)} frontmost=${frontmost()} keep=${keepDir}`);
	console.log(
		JSON.stringify({
			rounds,
			startLoad,
			endLoad,
			ceiling,
			launchLoads,
			keepDir,
			cells: Object.fromEntries(
				CELLS.map((cell) => [cell.name, byCell.get(cell.name) ?? []]),
			),
		}),
	);
	return 0;
}

if (import.meta.main) {
	const cli = cac("startup-pump-ab");
	cli.option("--rounds <n>", "interleaved rounds per cell (default 8)", { default: "8" });
	cli.option("--keep <dir>", "directory that keeps every sample JSON");
	cli.help();
	const parsed = cli.parse();
	process.exitCode = await main(Number(parsed.options.rounds), String(parsed.options.keep ?? ""));
}
