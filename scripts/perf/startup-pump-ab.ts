/**
 * The 2x2 startup-pump A/B: first-tick deferral (`CRUST_DEFER_FIRST_PUMP_TICK`) crossed with
 * the boot-phase fast interval (`CRUST_FAST_BOOT_PUMP`), one compiled app binary, env per
 * launch, cells rotated every round so position cannot masquerade as a winner. The deferral
 * verdict reads native-mark order (`firstPumpEntered` after `loadRequestIssued`); the cadence
 * verdict reads the app total and after-snapshot totals falling, not marks merely shifting.
 *
 * Refuses with exit 2 and no launch when the 1-minute load average is over 2.0 before the
 * first arm, mirroring `startup-budget.ts`. One discarded warm-up launch per cell first.
 *
 *   probe-run bun scripts/perf/startup-pump-ab.ts [--rounds 8] [--keep <dir>]
 */
import { readFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { buildAppArm, measureArm } from "./startup-budget-arms.ts";
import { keepSamplePath } from "./startup-budget-keep.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";

interface Cell {
	name: string;
	defer: boolean;
	fast: boolean;
}

const CELLS: readonly Cell[] = [
	{ name: "control", defer: false, fast: false },
	{ name: "defer", defer: true, fast: false },
	{ name: "fast", defer: false, fast: true },
	{ name: "both", defer: true, fast: true },
];

const SEGMENTS: readonly (readonly [string, string])[] = [
	["appLoadDone", "firstPumpEntered"],
	["firstPumpEntered", "windowNewEntered"],
	["windowNewEntered", "windowCreated"],
	["windowCreated", "loadRequestIssued"],
	["appLoadDone", "loadRequestIssued"],
	["loadRequestIssued", "firstFrameReportReceived"],
];

interface Sample {
	totalMs: number;
	afterSnapshotMs: number;
	marks: Record<string, number>;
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

function seg(sample: Sample, from: string, to: string): number | undefined {
	const marks = sample.nativeMarks;
	if (marks === undefined || marks[from] === undefined || marks[to] === undefined) {
		return undefined;
	}
	return (marks[to] - marks[from]) / 1_000_000;
}

function fmt(value: number | undefined): string {
	return value === undefined ? "absent" : value.toFixed(1);
}

function applyEnv(cell: Cell): void {
	if (cell.defer) process.env.CRUST_DEFER_FIRST_PUMP_TICK = "1";
	else delete process.env.CRUST_DEFER_FIRST_PUMP_TICK;
	if (cell.fast) process.env.CRUST_FAST_BOOT_PUMP = "1";
	else delete process.env.CRUST_FAST_BOOT_PUMP;
}

let seq = 0;

async function launchOnce(
	cell: Cell,
	stamp: string,
	keepDir: string,
	warmup: boolean,
	launchLoads: number[],
): Promise<Sample> {
	seq++;
	const label = `startup-pump-ab-${cell.name}-${stamp}-${seq}`;
	applyEnv(cell);
	const before = frontmost();
	const load = loadavg()[0] ?? 0;
	launchLoads.push(load);
	console.log(
		`launch seq=${seq} cell=${cell.name} warmup=${warmup} load=${load.toFixed(2)} frontmost.before=${before}`,
	);
	await measureArm("app", label, stamp, "bare-launch", { keepDir, warmup });
	const sample = JSON.parse(
		readFileSync(keepSamplePath(keepDir, label, warmup), "utf8"),
	) as Sample;
	console.log(
		`  totalMs=${sample.totalMs.toFixed(1)} afterSnapshotMs=${sample.afterSnapshotMs.toFixed(1)} frontmost.after=${frontmost()}`,
	);
	return sample;
}

async function main(rounds: number, keep: string): Promise<number> {
	const root = resolve(import.meta.dir, "../..");
	const keepDir = keep || join(tmpdir(), `crust-pump-ab-${Date.now().toString(36)}`);
	const startLoad = loadavg()[0] ?? 0;
	console.log(`load.start=${startLoad.toFixed(2)} frontmost=${frontmost()}`);
	if (startLoad > 2.0) {
		console.log(`REFUSED load ${startLoad.toFixed(2)} over 2.0 gate; no launches made`);
		return 2;
	}
	const prebuilt = await ensurePrebuiltShim(root);
	console.log(`shim=${prebuilt.path} built=${prebuilt.built}`);
	await buildAppArm(prebuilt.path);
	console.log("app arm built");
	const stamp = Date.now().toString(36);
	const launchLoads: number[] = [];
	for (const cell of CELLS) await launchOnce(cell, stamp, keepDir, true, launchLoads);
	const byCell = new Map<string, Sample[]>(CELLS.map((cell) => [cell.name, []]));
	const byRound: Sample[][] = [];
	for (let round = 0; round < rounds; round++) {
		const order = [
			...CELLS.slice(round % CELLS.length),
			...CELLS.slice(0, round % CELLS.length),
		];
		const row: Sample[] = [];
		for (const cell of order) {
			const sample = await launchOnce(cell, stamp, keepDir, false, launchLoads);
			byCell.get(cell.name)?.push(sample);
			row[CELLS.indexOf(cell)] = sample;
		}
		byRound.push(row);
	}
	const controlRound = byRound.map((row) => row[0]?.totalMs ?? Number.NaN);
	for (const cell of CELLS) {
		const samples = byCell.get(cell.name) ?? [];
		const paired = samples.map(
			(sample, index) => sample.totalMs - (controlRound[index] ?? Number.NaN),
		);
		const afterLoad = samples.filter((sample) => {
			const marks = sample.nativeMarks;
			if (marks === undefined) return false;
			const pump = marks.firstPumpEntered;
			const load = marks.loadRequestIssued;
			return pump !== undefined && load !== undefined && pump > load;
		}).length;
		console.log(
			`cell=${cell.name} n=${samples.length} totalP50=${fmt(p50(samples.map((s) => s.totalMs)))} ` +
				`afterSnapshotP50=${fmt(p50(samples.map((s) => s.afterSnapshotMs)))} ` +
				`pairedVsControlP50=${fmt(p50(paired))} firstPumpAfterLoad=${afterLoad}/${samples.length}`,
		);
		for (const [from, to] of SEGMENTS) {
			console.log(
				`  seg ${cell.name} ${from}->${to} p50Ms=${fmt(p50(samples.map((s) => seg(s, from, to)).filter((v): v is number => v !== undefined)))}`,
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
