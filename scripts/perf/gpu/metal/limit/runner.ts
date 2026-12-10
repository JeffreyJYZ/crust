// Limit-ramp runner: three axes, rotated per round, load per axis run, no survivors.
// Usage: bun runner.ts --binary <path> [--rounds 3] [--out <file>]
import { $ } from "bun";
import {
	AXES,
	type Axis,
	BUDGET_MS,
	buildCurves,
	type ConfigSample,
	describe,
} from "./summary.ts";

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	const next = argv[at + 1];
	return at >= 0 && next !== undefined ? next : fallback;
};

const binary = flag("binary", `${import.meta.dir}/build/metal-limit`);
const rounds = Number(flag("rounds", "3"));
const out = flag("out", "");

const load = async (): Promise<number> => {
	const text = await $`sysctl -n vm.loadavg`.text();
	const match = text.match(/\{ ([\d.]+) ([\d.]+) ([\d.]+) \}/);
	return match?.[1] ? Number(match[1]) : Number.NaN;
};

const match = (name: string): number => {
	const found = Bun.spawnSync({ cmd: ["pgrep", "-x", name] });
	return found.stdout.toString().trim().split("\n").filter(Boolean).length;
};

const samples: ConfigSample[] = [];
const axisLoads: Array<{
	round: number;
	axis: Axis;
	before: number;
	after: number;
}> = [];

try {
	for (let round = 1; round <= rounds; round++) {
		const rotate = round % 4;
		const order: Axis[] =
			rotate === 0
				? [...AXES].reverse()
				: rotate === 2
					? ["b", "z", "c", "a"]
					: rotate === 3
						? ["c", "a", "b", "z"]
						: AXES;
		for (const axis of order) {
			const before = await load();
			const proc = Bun.spawn({
				cmd: [binary, "--axis", axis],
				stdout: "pipe",
				stderr: "pipe",
			});
			let killed = false;
			const timer = setTimeout(() => {
				killed = true;
				proc.kill();
			}, 180_000);
			await proc.exited;
			clearTimeout(timer);
			const text = (await new Response(proc.stdout).text()).trim();
			for (const line of text.split("\n")) {
				if (!line.startsWith("{")) continue;
				samples.push({
					...(JSON.parse(line) as ConfigSample),
					axis,
					load: before,
				});
			}
			if (killed) console.log(`r${round} axis ${axis} killed on timeout`);
			const after = await load();
			axisLoads.push({ round, axis, before, after });
			const worst = Math.max(
				...samples
					.filter((s) => s.axis === axis)
					.map((s) => s.wallP50Ms),
			);
			console.log(
				`r${round} axis ${axis} load ${before} → ${after}` +
					(before > 2 || after > 2 ? "  CONTAMINATED (>2)" : "") +
					`  worst wall ${Number.isFinite(worst) ? worst.toFixed(2) : "n/a"} ms`,
			);
		}
	}
} finally {
	const left = match("metal-limit");
	if (left > 0) {
		const pids = Bun.spawnSync({ cmd: ["pgrep", "-x", "metal-limit"] })
			.stdout.toString()
			.trim();
		for (const pid of pids.split("\n").filter(Boolean)) {
			try {
				process.kill(Number(pid), "SIGKILL");
			} catch {}
		}
	}
	console.log(`survivors after cleanup: ${match("metal-limit")}`);
}

const curves = buildCurves(samples);
for (const axis of AXES) {
	for (const row of curves[axis]?.rows ?? []) {
		console.log(
			`  ${axis} ${String(row.config).padStart(8)} render ${String(row.encodeP50Ms).padStart(6)} | ` +
				`wait ${String(row.waitP50Ms).padStart(8)} | gpu ${String(row.gpuP50Ms).padStart(8)} | ` +
				`wall ${String(row.wallP50Ms).padStart(8)} | ${row.impliedFps} fps` +
				`${row.error ? ` ERR ${row.error}` : ""}`,
		);
	}
}
describe(curves);

const payload = {
	binary,
	host: (await $`sysctl -n machdep.cpu.brand_string`.text()).trim(),
	rounds,
	budgetMs: BUDGET_MS,
	contaminatedRuns: axisLoads.filter((l) => l.before > 2 || l.after > 2)
		.length,
	axisLoads,
	curves,
	samples,
};
if (out) {
	await Bun.write(out, JSON.stringify(payload, null, 2));
	console.log(`wrote ${out}`);
}
