// Metal first-frame runner: three rows, interleaved per round, p50/p95 per stage.
// Usage: bun runner.ts --binary <path> [--runs 21] [--out <file>]
import { $ } from "bun";
import { load, round2, type Sample, stageLabel, summarize } from "./stats.ts";

const argv = process.argv.slice(2);
function flag(name: string, fallback: string): string {
	const at = argv.indexOf(`--${name}`);
	const next = argv[at + 1];
	return at >= 0 && next !== undefined ? next : fallback;
}

const binary = flag("binary", `${import.meta.dir}/build/metal-first-frame`);
const rounds = Number(flag("runs", "21"));
const out = flag("out", "");

const ROWS: Array<{ row: string; flag: string }> = [
	{ row: "device", flag: "--device" },
	{ row: "present", flag: "--present" },
	{ row: "pipeline", flag: "--pipeline" },
];

const top = await $`ps -Ao pcpu,args -r`.text();
console.log("top cpu at start:\n" + top.split("\n").slice(0, 4).join("\n"));

const samples: Sample[] = [];
const roundLoads: Array<{ round: number; before: number; after: number }> = [];

for (let round = 1; round <= rounds; round++) {
	const before = await load();
	// Rotate row order: a fixed order always hands the later rows a warmed machine.
	const order = round % 2 === 0 ? [...ROWS].reverse() : ROWS;
	for (const { row, flag: rowFlag } of order) {
		const started = performance.now();
		const proc = Bun.spawnSync({
			cmd: [binary, rowFlag],
			stdout: "pipe",
			stderr: "pipe",
		});
		const wallMs = performance.now() - started;
		const text = proc.stdout.toString().trim();
		const line = text.split("\n").findLast((l) => l.startsWith("{")) ?? "";
		let parsed: Record<string, unknown> = {};
		try {
			parsed = JSON.parse(line);
		} catch {
			parsed = {
				error: `unparsable rc=${proc.exitCode} ${proc.stderr.toString().slice(0, 200)}`,
			};
		}
		if (proc.exitCode !== 0 && parsed.error === undefined) {
			parsed.error = `exit ${proc.exitCode}: ${proc.stderr.toString().slice(0, 200)}`;
		}
		const num = (key: string) =>
			typeof parsed[key] === "number"
				? (parsed[key] as number)
				: undefined;
		const sample: Sample = {
			row,
			execToMainMs: num("execToMainMs") ?? Number.NaN,
			mainToQueueMs: num("mainToQueueMs"),
			mainToWindowMs: num("mainToWindowMs"),
			mainToDrawableMs: num("mainToDrawableMs"),
			mainToPresentMs: num("mainToPresentMs"),
			encodeMs: num("encodeMs"),
			commitToScheduledMs: num("commitToScheduledMs"),
			drawableWaitMs: num("drawableWaitMs"),
			execToPresentMs: num("execToPresentMs"),
			wallMs,
			libraryMs: num("libraryMs"),
			pipelineStateMs: num("pipelineStateMs"),
			surface:
				typeof parsed.surface === "string" ? parsed.surface : undefined,
			error: typeof parsed.error === "string" ? parsed.error : undefined,
			load: before,
		};
		samples.push(sample);
		const present = sample.mainToPresentMs?.toFixed(2) ?? "n/a";
		const extra = sample.error ? ` ERR ${sample.error}` : "";
		console.log(
			`r${round} ${row.padEnd(8)} exec→main ${sample.execToMainMs.toFixed(2).padStart(7)} ` +
				`main→present ${present.padStart(7)} ${sample.surface ?? ""}${extra}`,
		);
	}
	const after = await load();
	roundLoads.push({ round, before, after });
	console.log(
		`  load ${before} → ${after}${before > 2 || after > 2 ? "  CONTAMINATED (>2)" : ""}`,
	);
}

const rows: Record<string, unknown> = {};
for (const { row } of ROWS) {
	const summary = summarize(samples, row);
	rows[row] = summary;
	const stages = Object.entries(summary.stages)
		.filter(([, v]) => v !== null)
		.map(([k, v]) => `${stageLabel(k)} ${v?.p50}/${v?.p95}`)
		.join("  ");
	const pad = (v: number | undefined) => String(v ?? "n/a").padStart(7);
	console.log(`${row.padEnd(8)} stages p50/p95: ${stages}`);
	console.log(
		`${row.padEnd(8)} n=${String(summary.launches).padStart(3)} ` +
			`exec→main p50 ${pad(summary.execToMain.p50)} p95 ${pad(summary.execToMain.p95)} | ` +
			`main→present p50 ${pad(summary.mainToPresent?.p50)} p95 ${pad(summary.mainToPresent?.p95)} | ` +
			`exec→present p50 ${pad(summary.execToPresent?.p50)} p95 ${pad(summary.execToPresent?.p95)}`,
	);
}

const pipeline = (rows.pipeline as ReturnType<typeof summarize> | undefined)
	?.libraryMs;
const state = (rows.pipeline as ReturnType<typeof summarize> | undefined)
	?.pipelineStateMs;
console.log(
	`pipeline build: library p50 ${String(pipeline?.p50).padStart(7)} ms, ` +
		`state p50 ${String(state?.p50).padStart(7)} ms, ` +
		`combined p50 ${round2((pipeline?.p50 ?? 0) + (state?.p50 ?? 0))} ms`,
);

const payload = {
	binary,
	swift: (await $`swiftc --version`.text())
		.split("\n")
		.slice(0, 2)
		.join(" ")
		.trim(),
	host: (await $`sysctl -n machdep.cpu.brand_string`.text()).trim(),
	rounds,
	contaminatedRounds: roundLoads.filter((r) => r.before > 2 || r.after > 2)
		.length,
	roundLoads,
	rows,
	samples,
};
if (out) {
	await Bun.write(out, JSON.stringify(payload, null, 2));
	console.log(`wrote ${out}`);
}
