/**
 * The structural half of the startup gate: build the shipped fixture, count
 * the modules its entry evaluates, and start the built binary once. None of
 * it reads a wall clock, so all of it holds on a runner under load 131 where
 * the timing budget refuses. Prints one JSON line; exit 1 names the failed
 * check, exit 0 passes structural checks even when paint skipped in this
 * environment (rendered as such, never as a paint pass).
 *
 *   bun scripts/perf/startup-structural.ts
 *
 * Set `STARTUP_STRUCTURAL_WINDOW=true` when a window session is available;
 * without it the binary-start probe skips by name instead of launching.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { APP_BINARY, buildAppArm } from "./startup-budget-arms.ts";
import { appArmEnv, launch } from "./startup-budget-launch.ts";
import { ensurePrebuiltShim } from "./startup-budget-shim.ts";
import { countEntryModules } from "./startup-module-count.ts";
import {
	bytecodeFellBack,
	classifyBinaryStart,
	exceedsModuleCeiling,
	MODULE_COUNT_CEILING,
} from "./startup-structural-checks.ts";

const root = resolve(import.meta.dir, "../..");
const fixtureEntry = join(root, "scripts/perf/fixtures/startup-app/main.ts");
/** Long enough for a loaded runner to boot the binary; the paint refusal inside it fires at 20 s. */
const START_TIMEOUT_MS = 30_000;

interface SamplePaint {
	painted?: boolean;
	framesDrawn?: number;
}

async function probeBinary(windowAvailable: boolean): Promise<{
	started: string;
	paint: string;
}> {
	if (!windowAvailable) return { started: "skipped", paint: "skipped" };
	const dir = mkdtempSync(join(tmpdir(), "crust-startup-structural-"));
	const out = join(dir, "sample.json");
	try {
		const startedAt = Date.now();
		const run = await launch([APP_BINARY], {
			cwd: join(root, "scripts/perf/fixtures/startup-app"),
			env: appArmEnv(out, "startup-structural"),
			timeoutMs: START_TIMEOUT_MS,
		});
		const elapsed = Date.now() - startedAt;
		let painted = false;
		try {
			const sample = JSON.parse(readFileSync(out, "utf8")) as SamplePaint;
			painted = sample.painted === true || (sample.framesDrawn ?? 0) >= 1;
		} catch {
			painted = false;
		}
		const verdict = classifyBinaryStart({
			code: run.code,
			output: `${run.stderr}\n${run.stdout}`,
			painted,
			timedOut: elapsed >= START_TIMEOUT_MS - 500,
			windowAvailable: true,
		});
		return { started: verdict.started, paint: verdict.paint };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function main(): Promise<number> {
	try {
		const prebuilt = await ensurePrebuiltShim(root);
		const modules = countEntryModules(fixtureEntry, root);
		const buildOutput = await buildAppArm(prebuilt.path);
		if (!existsSync(APP_BINARY)) throw new Error(`built binary missing at ${APP_BINARY}`);
		const fellBack = bytecodeFellBack(buildOutput);
		const binary = await probeBinary(process.env.STARTUP_STRUCTURAL_WINDOW === "true");
		console.log(
			JSON.stringify({
				bytecodeFellBack: fellBack,
				binaryStarted: binary.started,
				paint: binary.paint,
				modules,
				moduleCeiling: MODULE_COUNT_CEILING,
			}),
		);
		if (fellBack) {
			console.error("startup-structural: FAIL bytecode fell back to a plain compile");
			return 1;
		}
		if (binary.started === "no") {
			console.error("startup-structural: FAIL built binary did not start");
			return 1;
		}
		if (exceedsModuleCeiling(modules)) {
			console.error(
				`startup-structural: FAIL module count ${modules} exceeds ceiling ${MODULE_COUNT_CEILING}`,
			);
			return 1;
		}
		return 0;
	} catch (error) {
		const why = error instanceof Error ? error.message : String(error);
		console.error(`startup-structural: FAIL ${why.replace(/\s+/g, " ").trim().slice(0, 300)}`);
		return 1;
	}
}

if (import.meta.main) {
	process.exitCode = await main();
}
