// Scene runner: the spec size once, then three alternating sweeps per honest size, control rows first
// inside every sweep. One blocking foreground spawn per row, load before and after, no survivors.
// Usage: bun runner.ts --binary <path> [--frames 300] [--samples 200] [--out <file>]
import { frontmost, hostName, survivors } from "./host.ts";
import { dims, makeProbe, runSweep, type Size } from "./probe.ts";
import { readbackStats } from "./readback-stats.ts";
import { describe, summarise } from "./sweep.ts";

const argv = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
	const at = argv.indexOf(`--${name}`);
	const next = argv[at + 1];
	return at >= 0 && next !== undefined ? next : fallback;
};
if (argv.includes("--visible") && process.env.CRUST_SCENE_VISIBLE !== "1") {
	console.error(
		"refused: --visible needs CRUST_SCENE_VISIBLE=1; the owner has not approved a window",
	);
	process.exit(4);
}

const binary = flag("binary", `${import.meta.dir}/build/metal-scene`);
const frames = flag("frames", "300");
const samples = flag("samples", "200");
const out = flag("out", "");

const SPEC: Size = {
	width: "3600",
	height: "2560",
	label: "spec 1800x1280 pt",
};
const LARGE: Size = {
	width: "2560",
	height: "1664",
	label: "1280x832 pt panel",
};
const SMALL: Size = {
	width: "1800",
	height: "1200",
	label: "900x600 pt window",
};
// Three sweeps per honest size, alternating small and large so drift lands on both.
const ALTERNATING: Size[] = [SMALL, LARGE, SMALL, LARGE, SMALL, LARGE];

const probe = makeProbe(binary);
const frontBefore = frontmost();
console.log(`frontmost before: ${frontBefore}`);

// The spec size first, so the comparator's post-fix cost pair exists even if the rest is interrupted.
const sweeps = [await runSweep(probe, SPEC, 0, frames, samples)];
for (const [i, size] of ALTERNATING.entries()) {
	sweeps.push(await runSweep(probe, size, i + 1, frames, samples));
}

const pngPath = `${import.meta.dir}/parity-batched-frame0.png`;
const statsPath = `${import.meta.dir}/parity-batched-frame0.stats.json`;
const parity = await probe([
	"--mode",
	"parity",
	"--png",
	pngPath,
	...dims(SPEC),
]);
if (parity) {
	const stats = readbackStats(String(parity.path));
	await Bun.write(
		statsPath,
		`${JSON.stringify(
			{
				source: "raw RGBA in scratch, full resolution, not committed",
				sha256: parity.sha256,
				bytes: parity.bytes,
				surface: parity.surface,
				png: pngPath,
				...stats,
			},
			null,
			2,
		)}\n`,
	);
	console.log(
		`\nparity ${parity.surface} at ${parity.at} sha256 ${parity.sha256}`,
	);
}

const rows = sweeps.flatMap((s) => s.rows);
const latencies = sweeps.flatMap((s) => s.latencies);
const summaries = summarise(rows);
describe(summaries);

const frontAfter = frontmost();
console.log(`\nfrontmost after: ${frontAfter}`);
for (const pid of survivors()) {
	try {
		process.kill(Number(pid), "SIGKILL");
	} catch {}
}
const remaining = survivors();
console.log(`survivors after cleanup: ${remaining.length}`);

const payload = {
	at: new Date().toISOString(),
	binary,
	host: await hostName(),
	frames: Number(frames),
	latencySamples: Number(samples),
	frontmostBefore: frontBefore,
	frontmostAfter: frontAfter,
	survivors: remaining.length,
	sweeps,
	summaries,
	latencies,
	parity,
};
if (out) {
	await Bun.write(out, JSON.stringify(payload, null, 2));
	console.log(`wrote ${out}`);
}
