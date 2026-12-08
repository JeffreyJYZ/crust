/** One arm of the startup budget per process: each driver is single-shot and writes one sample. */
import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ShimRoute } from "./startup-budget-summary.ts";

const root = resolve(import.meta.dir, "../..");
const samples = join(root, "docs/reviews/perf/startup");
const CHILD_TIMEOUT_MS = 30_000;

export type BudgetArm = "bare" | "platform" | "app";

/** The bare arm the budget pairs everything against: stock AppKit with an inline page. */
export const BARE_ARM = "bare-inline";

interface ArmSpec {
	/** The driver under `scripts/perf/` that measures this arm. */
	driver: string;
	/** Extra CLI the driver needs. */
	extra: readonly string[];
}

/**
 * `bare` is the AppKit floor, `platform` the old crust scaffold (platform, bridge,
 * window, page), and `app` the real path through `startApp` with a config file.
 */
export const BUDGET_ARMS: Record<BudgetArm, ArmSpec> = {
	bare: { driver: "startup-bare.ts", extra: ["--arm", BARE_ARM] },
	platform: { driver: "startup.ts", extra: [] },
	app: { driver: "startup-app.ts", extra: [] },
};

interface Launch {
	code: number;
	stdout: string;
	stderr: string;
}

interface Sample {
	totalMs: number;
	painted?: boolean;
	/** The shim the arm's own process loaded; absent on the bare arm, which loads none. */
	shim?: ShimRoute;
}

/** What one arm run contributed: its total and the shim route it took. */
export interface ArmSample {
	totalMs: number;
	shim?: ShimRoute;
}

/** The last non-empty line of a child's output, trimmed for an error message. */
export function tail(text: string): string {
	const lines = text
		.trim()
		.split("\n")
		.filter((line) => line.trim().length > 0);
	return (lines.at(-1) ?? "").trim().slice(0, 200);
}

async function launch(cmd: string[]): Promise<Launch> {
	const child = Bun.spawn({ cmd, cwd: root, stdout: "pipe", stderr: "pipe" });
	const timer = setTimeout(() => child.kill("SIGTERM"), CHILD_TIMEOUT_MS);
	try {
		const [stdout, stderr, code] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		return { code, stdout, stderr };
	} finally {
		clearTimeout(timer);
	}
}

/** Measure one arm once, read its sample, and leave none behind in the repo. */
export async function measureArm(arm: BudgetArm, round: number, stamp: string): Promise<ArmSample> {
	const label = `startup-budget-${arm}-${stamp}-${round}`;
	const path = join(samples, `${label}.json`);
	const spec = BUDGET_ARMS[arm];
	const cmd = [
		process.execPath,
		join("scripts/perf", spec.driver),
		"measure",
		"--label",
		label,
		...spec.extra,
	];
	const run = await launch(cmd);
	try {
		if (run.code !== 0) {
			const why = tail(run.stderr || run.stdout);
			throw new Error(`${arm} run ${round} exited ${run.code}: ${why}`);
		}
		const sample = JSON.parse(readFileSync(path, "utf8")) as Sample;
		if (sample.painted === false)
			throw new Error(`${arm} run ${round} never reached first paint`);
		if (!Number.isFinite(sample.totalMs) || sample.totalMs <= 0) {
			throw new Error(`${arm} run ${round} reported ${sample.totalMs} ms`);
		}
		return {
			totalMs: sample.totalMs,
			...(sample.shim === undefined ? {} : { shim: sample.shim }),
		};
	} finally {
		// The drivers always write their sample into the repo; a budget run leaves none.
		rmSync(path, { force: true });
	}
}
