// One sweep of the scene probe: control rows first, then both content variants, then their latency
// runs. Each spawn blocks until the probe exits, and load is read before and after it.
import { load } from "./host.ts";

export type Size = { width: string; height: string; label: string };
export type Row = Record<string, unknown>;
export type Sweep = {
	index: number;
	surface: string;
	label: string;
	startedAt: string;
	finishedAt: string;
	rows: Row[];
	latencies: Row[];
};

export const CONTROLS = [
	"clear",
	"quad",
	"sprites500",
	"sprites1000",
	"sprites2000",
	"batchedNoBloom",
];
export const VARIANTS = ["batched", "unbatched"];
export const dims = (size: Size) => [
	"--width",
	size.width,
	"--height",
	size.height,
];

export type Probe = (args: string[]) => Promise<Row | null>;

export function makeProbe(binary: string): Probe {
	return async (args: string[]): Promise<Row | null> => {
		const before = await load();
		const proc = Bun.spawn({
			cmd: [binary, ...args],
			stdout: "pipe",
			stderr: "pipe",
		});
		const timer = setTimeout(() => proc.kill(), 300_000);
		const code = await proc.exited;
		clearTimeout(timer);
		const text = (await new Response(proc.stdout).text()).trim();
		const after = await load();
		const line = text
			.split("\n")
			.reverse()
			.find((l) => l.startsWith("{"));
		if (!line) {
			console.log(
				`  ${args.join(" ")} exited ${code} with no JSON: ${text.slice(0, 200)}`,
			);
			return null;
		}
		return {
			...(JSON.parse(line) as Row),
			loadBefore: before,
			loadAfter: after,
			contaminated: before > 2 || after > 2,
		};
	};
}

const show = (row: Row, tag: string, name: string): void => {
	const mark = row.contaminated ? "  CONTAMINATED (>2)" : "";
	if (tag === "control") {
		console.log(
			`  control ${name.padEnd(13)} p50 ${String(row.wallP50Ms).padStart(7)} ms  ` +
				`gpu ${String(row.gpuP50Ms).padStart(7)}  load ${row.loadBefore}${mark}`,
		);
		return;
	}
	console.log(
		`  variant ${name.padEnd(13)} p50 ${String(row.wallP50Ms).padStart(7)} ms  ` +
			`p95 ${String(row.wallP95Ms).padStart(7)}  gpu ${String(row.gpuP50Ms).padStart(7)}  ` +
			`over16 ${row.over16Ms}  ${row.impliedFps} fps  load ${row.loadBefore}${mark}`,
	);
};

export async function runSweep(
	probe: Probe,
	size: Size,
	index: number,
	frames: string,
	samples: string,
): Promise<Sweep> {
	const startedAt = new Date().toISOString();
	const rows: Row[] = [];
	const latencies: Row[] = [];
	console.log(
		`\nsweep ${index} ${size.width}x${size.height} (${size.label}) at ${startedAt}`,
	);
	for (const row of CONTROLS) {
		const sample = await probe([
			"--mode",
			"cost",
			"--row",
			row,
			"--frames",
			frames,
			...dims(size),
		]);
		if (!sample) continue;
		rows.push(sample);
		show(sample, "control", row);
	}
	for (const row of VARIANTS) {
		const sample = await probe([
			"--mode",
			"cost",
			"--row",
			row,
			"--frames",
			frames,
			...dims(size),
		]);
		if (!sample) continue;
		rows.push(sample);
		show(sample, "variant", row);
	}
	for (const row of VARIANTS) {
		const latency = await probe([
			"--mode",
			"latency",
			"--row",
			row,
			"--samples",
			samples,
			...dims(size),
		]);
		if (latency) latencies.push(latency);
	}
	return {
		index,
		surface: `${size.width}x${size.height}`,
		label: size.label,
		startedAt,
		finishedAt: new Date().toISOString(),
		rows,
		latencies,
	};
}
