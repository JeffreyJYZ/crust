/**
 * Paired startup comparison of the dev app arm against the same fixture built and
 * launched as a compiled binary.
 *
 *   bun scripts/perf/startup-shipped.ts --pairs 10
 *
 * Arm A is the budget's dev path: `bun scripts/perf/startup-app.ts measure`, which
 * transpiles the runtime and the fixture at launch. Arm B is `crust build`'s own
 * binary for the same fixture, started directly (never through LaunchServices), with
 * the fixture entry writing the sample itself under `CRUST_STARTUP_OUT`.
 *
 * Both arms of a pair run back to back, alternating which goes first, so machine
 * drift lands on both and cancels in the per-pair difference. Load is read before
 * every run; over `LOAD_LIMIT` the readings are contaminated and the paired
 * difference is the number to trust, not the absolute totals. Writes
 * `docs/reviews/perf/startup-shipped.json`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { type Pair, print } from "./startup-shipped-format.ts";

const root = resolve(import.meta.dir, "../..");
const fixture = join(root, "scripts/perf/fixtures/startup-app");
/** The bundle's executable: the shipped binary, run directly. */
const binary = join(fixture, "dist/Startup app arm.app/Contents/MacOS/crust-app");
const devSamples = join(root, "docs/reviews/perf/startup");
const outFile = join(root, "docs/reviews/perf/startup-shipped.json");
const CHILD_TIMEOUT_MS = 30_000;

interface Sample {
	totalMs: number;
	marks: Record<string, number>;
	painted?: boolean;
	/** rAF callbacks the page counted; a sample under 1 is refused, never compared. */
	framesDrawn?: number;
	shim?: { kind: string; durationMs?: number };
}

const load = (): number => loadavg()[0] ?? 0;
const round2 = (value: number): number => Math.round(value * 100) / 100;

async function run(cmd: string[], cwd: string, env?: Record<string, string>): Promise<string> {
	const child = Bun.spawn({
		cmd,
		cwd,
		env: { ...process.env, ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const timer = setTimeout(() => child.kill("SIGTERM"), CHILD_TIMEOUT_MS);
	try {
		const [stdout, stderr, code] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		if (code !== 0) {
			throw new Error(`${cmd[0]} exited ${code}: ${(stderr || stdout).trim().slice(-400)}`);
		}
		return stdout;
	} finally {
		clearTimeout(timer);
	}
}

function readSample(path: string): Sample {
	const sample = JSON.parse(readFileSync(path, "utf8")) as Sample;
	if (sample.painted === false) throw new Error(`${path} never reached first paint`);
	if (!Number.isFinite(sample.framesDrawn) || (sample.framesDrawn ?? 0) < 1) {
		throw new Error(
			`${path} refused: zero frames drawn (framesDrawn=${String(sample.framesDrawn)})`,
		);
	}
	if (!Number.isFinite(sample.totalMs) || sample.totalMs <= 0) {
		throw new Error(`${path} reported ${sample.totalMs} ms`);
	}
	return sample;
}

/** Arm A: the budget's dev path, one process, sample written by its driver. */
async function devArm(round: number, stamp: string): Promise<Sample> {
	const label = `startup-shipped-dev-${stamp}-${round}`;
	const path = join(devSamples, `${label}.json`);
	try {
		await run(
			[process.execPath, "scripts/perf/startup-app.ts", "measure", "--label", label],
			root,
		);
		return readSample(path);
	} finally {
		rmSync(path, { force: true });
	}
}

/** Arm B: the shipped binary of the same fixture, started directly, entry writes the sample. */
async function shippedArm(round: number, stamp: string): Promise<Sample> {
	const path = join(process.env.TMPDIR ?? "/tmp", `crust-startup-shipped-${stamp}-${round}.json`);
	const label = `startup-shipped-binary-${stamp}-${round}`;
	try {
		// Probe env only: the fixture entry's occlusion gate (probe-occlusion.ts) reads
		// these two flags, which no bundle or config carries into a normal launch.
		await run([binary], fixture, {
			CRUST_STARTUP_OUT: path,
			CRUST_STARTUP_LABEL: label,
			CRUST_TEST: "1",
			CRUST_STARTUP_PROBE_OCCLUSION: "1",
		});
		return readSample(path);
	} finally {
		rmSync(path, { force: true });
	}
}

async function measure(pairs: number): Promise<number> {
	if (!existsSync(binary)) {
		throw new Error(
			`no shipped binary at ${binary}; run: bun src/cli/index.ts build --dir ${fixture}`,
		);
	}
	mkdirSync(devSamples, { recursive: true });
	const stamp = Date.now().toString(36);
	const records: Pair[] = [];
	for (let round = 0; round < pairs; round++) {
		const order = round % 2 === 0 ? "dev-first" : "shipped-first";
		let dev: Sample;
		let shipped: Sample;
		let loadDev: number;
		let loadShipped: number;
		if (order === "dev-first") {
			loadDev = load();
			dev = await devArm(round, stamp);
			loadShipped = load();
			shipped = await shippedArm(round, stamp);
		} else {
			loadShipped = load();
			shipped = await shippedArm(round, stamp);
			loadDev = load();
			dev = await devArm(round, stamp);
		}
		records.push({
			round,
			order,
			loadDev: round2(loadDev),
			loadShipped: round2(loadShipped),
			devMs: dev.totalMs,
			shippedMs: shipped.totalMs,
			dev: dev.marks,
			shipped: shipped.marks,
			...(dev.shim === undefined
				? {}
				: { devShim: { kind: dev.shim.kind, durationMs: dev.shim.durationMs } }),
		});
		console.log(
			`#${round + 1} ${order} load ${round2(loadDev)}/${round2(loadShipped)} ` +
				`dev ${dev.totalMs.toFixed(1)} shipped ${shipped.totalMs.toFixed(1)} ` +
				`delta ${(shipped.totalMs - dev.totalMs).toFixed(1)}`,
		);
	}
	writeFileSync(outFile, `${JSON.stringify(records, null, 2)}\n`, "utf8");
	print(records);
	return 0;
}

if (import.meta.main) {
	const cli = cac("startup-shipped");
	cli.option("--pairs <n>", "paired rounds, one dev and one shipped run each", {
		default: "10",
	});
	cli.help();
	const parsed = cli.parse();
	try {
		process.exitCode = await measure(Number(parsed.options.pairs));
	} catch (error) {
		console.error(`startup-shipped: FAIL ${error instanceof Error ? error.message : error}`);
		process.exitCode = 2;
	}
}
