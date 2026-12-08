/**
 * Paired, interleaved runs of the bare floor against three app arms, with the load
 * read before every run: the validity experiment behind the startup budget's
 * app-arm number.
 *
 *   bun scripts/perf/startup-valid.ts --pairs 12
 *
 * Writes every pair to <out>/pairs.json and prints one p50 per arm plus its paired
 * overhead over bare.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import { cac } from "cac";
import { measureArm } from "./startup-budget-arms.ts";
import { MAX_LOAD, percentile } from "./startup-budget-summary.ts";
import type { Arm } from "./startup-valid-probe.ts";

const root = resolve(import.meta.dir, "../..");
const ARMS: readonly Arm[] = ["own-hold", "current-offscreen-hold", "current-visible"];

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Frontmost app, read only; the query itself activates nothing. */
async function frontmost(): Promise<string> {
	const child = Bun.spawn({
		cmd: [
			"osascript",
			"-e",
			'tell application "System Events" to get name of first process whose frontmost is true',
		],
		stdout: "pipe",
		stderr: "pipe",
	});
	const text = (await new Response(child.stdout).text()).trim();
	await child.exited;
	return text;
}

/** The load gate before every run: wait a bounded while, then refuse rather than measure noise. */
async function loadGate(ceiling: number): Promise<number> {
	for (let tries = 0; tries < 24; tries++) {
		const load = loadavg()[0] ?? 0;
		if (load <= ceiling) return load;
		await sleep(5_000);
	}
	throw new Error(`load ${(loadavg()[0] ?? 0).toFixed(2)} stayed over ${ceiling}: contaminated`);
}

interface Pair {
	round: number;
	arm: Arm;
	order: "bare-first" | "arm-first";
	loadBare: number;
	loadArm: number;
	bareMs: number;
	armMs: number;
	frontmostBefore?: string;
	frontmostAfter?: string;
	marks?: Record<string, number>;
}

interface ArmSample {
	totalMs: number;
	marks: Record<string, number>;
}

async function runArm(arm: Arm, round: number, stamp: string, out: string): Promise<ArmSample> {
	const label = `startup-valid-${arm}-${stamp}-${round}`;
	const path = join(out, `${label}.json`);
	const child = Bun.spawn({
		cmd: [
			process.execPath,
			"scripts/perf/startup-valid-probe.ts",
			"measure",
			"--arm",
			arm,
			"--label",
			label,
			"--out",
			out,
		],
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	try {
		if (code !== 0) throw new Error(`${arm} run ${round} exited ${code}: ${(stderr || stdout).trim()}`);
		const sample = JSON.parse(readFileSync(path, "utf8")) as {
			totalMs: number;
			painted: boolean;
			marks: Record<string, number>;
		};
		if (!sample.painted) throw new Error(`${arm} run ${round} never reached first paint`);
		return { totalMs: sample.totalMs, marks: sample.marks };
	} finally {
		rmSync(path, { force: true });
	}
}

async function measure(pairs: number, out: string, ceiling: number): Promise<number> {
	mkdirSync(out, { recursive: true });
	const stamp = Date.now().toString(36);
	const records: Pair[] = [];
	const loads: number[] = [];
	for (let round = 0; round < pairs * ARMS.length; round++) {
		const arm = ARMS[round % ARMS.length] as Arm;
		const order = round % 2 === 0 ? "bare-first" : "arm-first";
		const pair: Partial<Pair> = { round, arm, order };
		const bare = async (): Promise<void> => {
			const load = await loadGate(ceiling);
			pair.loadBare = load;
			// The bare arm loads no shim, so only its total crosses this boundary.
			pair.bareMs = (await measureArm("bare", round, stamp)).totalMs;
			loads.push(load);
		};
		const app = async (): Promise<void> => {
			const load = await loadGate(ceiling);
			pair.loadArm = load;
			if (arm === "current-visible") pair.frontmostBefore = await frontmost();
			const sample = await runArm(arm, round, stamp, out);
			pair.armMs = sample.totalMs;
			pair.marks = sample.marks;
			if (arm === "current-visible") pair.frontmostAfter = await frontmost();
			loads.push(load);
		};
		if (order === "bare-first") {
			await bare();
			await app();
		} else {
			await app();
			await bare();
		}
		records.push(pair as Pair);
	}
	writeFileSync(join(out, "pairs.json"), `${JSON.stringify(records, null, 2)}\n`, "utf8");
	const bareP50 = percentile(records.map((r) => r.bareMs), 0.5);
	console.log(`bare p50 ${bareP50} ms  maxLoad ${Math.max(...loads).toFixed(2)}`);
	for (const arm of ARMS) {
		const rows = records.filter((r) => r.arm === arm);
		const totals = rows.map((r) => r.armMs);
		const over = rows.map((r) => r.armMs - r.bareMs);
		const stolen = rows.filter(
			(r) => r.frontmostBefore !== undefined && r.frontmostBefore !== r.frontmostAfter,
		).length;
		console.log(
			`${arm}: n=${rows.length} p50=${percentile(totals, 0.5)} ` +
				`overheadP50=${percentile(over, 0.5)} overheadP95=${percentile(over, 0.95)} ` +
				`min=${Math.min(...over)} max=${Math.max(...over)}` +
				(arm === "current-visible" ? ` focusChanged=${stolen}` : ""),
		);
	}
	return 0;
}

if (import.meta.main) {
	const cli = cac("startup-valid");
	cli.option("--pairs <n>", "pairs per app arm", { default: "12" });
	cli.option("--max-load <n>", "load ceiling checked before every run", {
		default: String(MAX_LOAD),
	});
	cli.option("--out <dir>", "sample directory", {
		default: join(
			process.env.TMPDIR ?? "/tmp",
			"opencode/startup-valid",
		),
	});
	cli.help();
	const parsed = cli.parse();
	try {
		process.exitCode = await measure(
			Number(parsed.options.pairs),
			resolve(String(parsed.options.out)),
			Number(parsed.options.maxLoad),
		);
	} catch (error) {
		console.error(`startup-valid: FAIL ${error instanceof Error ? error.message : error}`);
		process.exitCode = 2;
	}
}
