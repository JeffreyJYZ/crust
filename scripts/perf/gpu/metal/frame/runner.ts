// Frame-cost runner: three rows, interleaved per round, load per round, no survivors.
// Usage: bun runner.ts --binary <path> [--rounds 3] [--out <file>]
import { $ } from "bun";

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	const next = argv[at + 1];
	return at >= 0 && next !== undefined ? next : fallback;
};

const binary = flag("binary", `${import.meta.dir}/build/metal-frame`);
const rounds = Number(flag("rounds", "3"));
const out = flag("out", "");

const ROWS: Array<{ row: string; flag: string }> = [
	{ row: "throughput", flag: "--throughput" },
	{ row: "vsync", flag: "--vsync" },
	{ row: "clear-only", flag: "--clear-only" },
];

type Sample = { row: string; load: number; wallMs: number } & Record<
	string,
	number
>;

const load = async (): Promise<number> => {
	const text = await $`sysctl -n vm.loadavg`.text();
	const match = text.match(/\{ ([\d.]+) ([\d.]+) ([\d.]+) \}/);
	return match?.[1] ? Number(match[1]) : Number.NaN;
};

const pct = (values: number[], q: number): number => {
	const sorted = values
		.filter((v) => Number.isFinite(v))
		.sort((a, b) => a - b);
	if (sorted.length === 0) return Number.NaN;
	return (
		sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ??
		Number.NaN
	);
};

const r3 = (value: number): number => Math.round(value * 1000) / 1000;

const survivors = async (): Promise<number> => {
	const found = Bun.spawnSync({ cmd: ["pgrep", "-x", "metal-frame"] });
	return found.stdout.toString().trim().split("\n").filter(Boolean).length;
};

const samples: Sample[] = [];
const roundLoads: Array<{ round: number; before: number; after: number }> = [];

try {
	for (let round = 1; round <= rounds; round++) {
		const before = await load();
		const order = round % 2 === 0 ? [...ROWS].reverse() : ROWS;
		for (const { row, flag: rowFlag } of order) {
			const started = performance.now();
			const proc = Bun.spawn({
				cmd: [binary, rowFlag],
				stdout: "pipe",
				stderr: "pipe",
			});
			let killed = false;
			const deadline = setTimeout(() => {
				killed = true;
				proc.kill();
			}, 120_000);
			const exitCode = await proc.exited;
			clearTimeout(deadline);
			const wallMs = performance.now() - started;
			const text = (await new Response(proc.stdout).text()).trim();
			const line =
				text.split("\n").findLast((l) => l.startsWith("{")) ?? "";
			let parsed: Record<string, number> = {};
			try {
				parsed = JSON.parse(line);
			} catch {
				parsed = { error: 1 };
			}
			const sample = { ...parsed, row, load: before, wallMs } as Sample;
			if (killed || exitCode !== 0) sample.error = 1;
			samples.push(sample);
			console.log(
				`r${round} ${row.padEnd(11)} fps ${String(parsed.fps ?? "n/a").padStart(7)} ` +
					`cpu ${String(parsed.cpuPerFrameMs ?? "n/a").padStart(6)} ` +
					`gpu ${String(parsed.gpuPerFrameMs ?? "n/a").padStart(6)} ` +
					`acquire ${String(parsed.acquirePerFrameMs ?? "n/a").padStart(6)} ` +
					`frames ${parsed.frames ?? "n/a"}${sample.error ? " ERR" : ""}`,
			);
		}
		const after = await load();
		roundLoads.push({ round, before, after });
		console.log(
			`  load ${before} → ${after}${before > 2 || after > 2 ? "  CONTAMINATED (>2)" : ""}`,
		);
	}
} finally {
	const left = await survivors();
	if (left > 0) {
		const pids = Bun.spawnSync({ cmd: ["pgrep", "-x", "metal-frame"] })
			.stdout.toString()
			.trim();
		for (const pid of pids.split("\n").filter(Boolean)) {
			try {
				process.kill(Number(pid), "SIGKILL");
			} catch {}
		}
		console.log(`killed ${left} surviving probe(s)`);
	}
	console.log(`survivors after cleanup: ${await survivors()}`);
}

type Field = { p50: number; p95: number };
type RowSummary = {
	runs: number;
	failures: number;
	fps: Field;
	cpuPerFrameMs: Field;
	gpuPerFrameMs: Field;
	acquirePerFrameMs: Field;
	intervalP50Ms: Field;
	intervalP95Ms: Field;
	droppedFrames: Field;
	frames: Field;
};

const rows: Record<string, RowSummary> = {};
for (const { row } of ROWS) {
	const mine = samples.filter((s) => s.row === row && !s.error);
	const pick = (key: string) =>
		mine.map((s) => Number(s[key])).filter((v) => Number.isFinite(v));
	const field = (key: string): Field => ({
		p50: r3(pct(pick(key), 0.5)),
		p95: r3(pct(pick(key), 0.95)),
	});
	const summary: RowSummary = {
		runs: mine.length,
		failures: samples.filter((s) => s.row === row).length - mine.length,
		fps: field("fps"),
		cpuPerFrameMs: field("cpuPerFrameMs"),
		gpuPerFrameMs: field("gpuPerFrameMs"),
		acquirePerFrameMs: field("acquirePerFrameMs"),
		intervalP50Ms: field("intervalP50Ms"),
		intervalP95Ms: field("intervalP95Ms"),
		droppedFrames: field("droppedFrames"),
		frames: field("frames"),
	};
	rows[row] = summary;
	console.log(
		`${row.padEnd(11)} n=${summary.frames.p50} fps ${summary.fps.p50} ` +
			`cpu p50 ${summary.cpuPerFrameMs.p50} p95 ${summary.cpuPerFrameMs.p95} | ` +
			`gpu p50 ${summary.gpuPerFrameMs.p50} p95 ${summary.gpuPerFrameMs.p95} | ` +
			`acquire ${summary.acquirePerFrameMs.p50}`,
	);
}

const payload = {
	binary,
	host: (await $`sysctl -n machdep.cpu.brand_string`.text()).trim(),
	rounds,
	roundLoads,
	rows,
	samples,
};
if (out) {
	await Bun.write(out, JSON.stringify(payload, null, 2));
	console.log(`wrote ${out}`);
}
