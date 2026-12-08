/** One arm of the startup budget per process: each driver is single-shot and writes one sample. */
import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");
const samples = join(root, "docs/reviews/perf/startup");
const CHILD_TIMEOUT_MS = 30_000;

export type BudgetArm = "bare" | "platform" | "app";

/**
 * The floor the budget pairs everything against by default: stock AppKit with an
 * inline page that has finished launching under a main menu, the state every real
 * app is in when its first window is ordered front. A floor that skips the launch
 * cannot show crust reaching the 10 ms budget, because the launch finish is work
 * crust must do and the old floor did not.
 */
export const BARE_ARM = "bare-launch";

/** The floor before 2026-12-09: ordered front without -finishLaunching or a menu. */
export const LEGACY_BARE_ARM = "bare-inline";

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
	bare: { driver: "startup-bare.ts", extra: [] },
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
}

const tail = (text: string): string => {
	const lines = text
		.trim()
		.split("\n")
		.filter((line) => line.trim().length > 0);
	return (lines.at(-1) ?? "").trim().slice(0, 200);
};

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
export async function measureArm(
	arm: BudgetArm,
	round: number,
	stamp: string,
	floor: string = BARE_ARM,
): Promise<number> {
	const label = `startup-budget-${arm}-${stamp}-${round}`;
	const path = join(samples, `${label}.json`);
	const spec = BUDGET_ARMS[arm];
	const extra = arm === "bare" ? ["--arm", floor] : spec.extra;
	const cmd = [
		process.execPath,
		join("scripts/perf", spec.driver),
		"measure",
		"--label",
		label,
		...extra,
	];
	const run = await launch(cmd);
	try {
		if (run.code !== 0) {
			const why = tail(run.stderr || run.stdout);
			throw new Error(`${arm} run ${round} exited ${run.code}: ${why}`);
		}
		const sample = JSON.parse(readFileSync(path, "utf8")) as Sample;
		if (sample.painted === false) throw new Error(`${arm} run ${round} never reached first paint`);
		if (!Number.isFinite(sample.totalMs) || sample.totalMs <= 0) {
			throw new Error(`${arm} run ${round} reported ${sample.totalMs} ms`);
		}
		return sample.totalMs;
	} finally {
		// The drivers always write their sample into the repo; a budget run leaves none.
		rmSync(path, { force: true });
	}
}
