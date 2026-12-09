/**
 * A compiled, shipped app must reach its first frame where a window can be drawn. The
 * startup fixture is built by the repo's own `crust build` and its binary launched
 * directly, the same artefact and path `scripts/perf/startup-budget.ts` measures. It
 * exists because the suite once passed while a shipped build never painted: the entry's
 * floating `main()` mounted its plugin after the bridge snapshot, the page's first-frame
 * report answered `unknown-command`, and no test launched a compiled binary to notice.
 *
 * Opt-in (`CRUST_PAINT_TEST=1`, set by the CI test step, the same pattern as
 * `CRUST_SWEEP_ACTIVATE`): a local run skips by name without launching, because
 * whether this desktop can draw a frame depends on the owner's Spaces, not on
 * the app. When opted in, the launch carries the probe's occlusion flags (the
 * shipped arm's gate in `scripts/perf/startup-budget-launch.ts`) and
 * `paint-decision.ts` reads the result: zero frames with no live frame
 * evidence skips by name as a suspended window, a crash or a live
 * `painted: false` fails loudly. The registration path that actually broke is
 * gated without pixels by the late-mount test in
 * `src/runtime-plugins-mount.test.ts`.
 */

import { afterAll, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import {
	decidePaintResult,
	PAINT_TEST_ENV,
	paintTestOptedIn,
	type PaintSample,
} from "./paint-decision.ts";

const root = resolve(import.meta.dir, "../..");
const fixture = join(root, "scripts/perf/fixtures/startup-app");
const shimName = `libcrust-shim-darwin-${process.arch}.dylib`;
const prebuilt = join(root, "dist/native", shimName);
const override = join(fixture, "dist/native", shimName);
const binary = join(fixture, "dist/Startup app arm.app/Contents/MacOS/crust-app");
const sample = join(tmpdir(), "crust-paint-test-sample.json");

async function spawnExit(
	cmd: string[],
	options: { cwd?: string; env?: Record<string, string>; timeoutMs: number },
): Promise<{ code: number; stdout: string; stderr: string }> {
	const child = Bun.spawn({
		cmd,
		cwd: options.cwd ?? root,
		env: { ...process.env, ...options.env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const timer = setTimeout(() => child.kill("SIGTERM"), options.timeoutMs);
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

function paintedSample(): PaintSample | undefined {
	if (!existsSync(sample)) return undefined;
	try {
		return JSON.parse(readFileSync(sample, "utf8")) as PaintSample;
	} catch {
		return undefined;
	}
}

afterAll(() => {
	rmSync(dirname(override), { recursive: true, force: true });
	rmSync(sample, { force: true });
});

test.skipIf(process.platform !== "darwin")(
	"a compiled fixture app reaches first frame and reports it",
	async () => {
		// Opt-in first, before any build: without it this desktop's Space layout
		// decides the result, not the app, so the run skips by name and launches
		// nothing. CI sets the variable on its test step.
		if (!paintTestOptedIn()) {
			console.log(
				`paint.test: SKIPPED, ${PAINT_TEST_ENV}=1 not set; ` +
					`set ${PAINT_TEST_ENV}=1 to run the compiled-fixture paint proof ` +
					"(the CI test step does); diagnostic only, registration path gated without pixels",
			);
			return;
		}
		// The bundle must carry a complete shim: a stale cached dylib is missing units, and the
		// launch then measures the shim fallback instead of the app. Build the checkout's own
		// prebuilt library when none is present, copy it in for the build only, remove it after.
		if (!existsSync(prebuilt)) {
			const built = await spawnExit([process.execPath, "run", "build:native"], {
				timeoutMs: 300_000,
			});
			expect(built.code, built.stderr).toBe(0);
		}
		mkdirSync(dirname(override), { recursive: true });
		copyFileSync(prebuilt, override);
		const build = await spawnExit(
			[process.execPath, "src/cli/index.ts", "build", "--dir", fixture],
			{ timeoutMs: 300_000 },
		);
		rmSync(dirname(override), { recursive: true, force: true });
		expect(build.code, build.stderr || build.stdout).toBe(0);
		expect(existsSync(binary)).toBe(true);

		rmSync(sample, { force: true });
		// The probe occlusion flags are the shipped arm's gate
		// (`appArmEnv` in `scripts/perf/startup-budget-launch.ts`): both must be
		// present for the fixture to disable occlusion detection and stamp its
		// `occlusionDisabled` mark, the signal the decision reads.
		const run = await spawnExit([binary], {
			cwd: fixture,
			env: {
				CRUST_STARTUP_OUT: sample,
				CRUST_STARTUP_LABEL: "paint-test",
				CRUST_TEST: "1",
				CRUST_STARTUP_PROBE_OCCLUSION: "1",
			},
			timeoutMs: 45_000,
		});

		// Zero frames alone never fails here: `paint-decision.ts` fails only a
		// crash, or a `painted: false` sample from a pipeline that demonstrably
		// lived. A suspended window skips by name and passes.
		const verdict = decidePaintResult({
			code: run.code,
			stdout: run.stdout,
			stderr: run.stderr,
			sample: paintedSample(),
		});
		if (verdict.kind === "pass") {
			expect(verdict.firstRafAt).toBeGreaterThan(0);
			return;
		}
		if (verdict.kind === "skip") {
			console.log(verdict.reason);
			return;
		}
		throw new Error(verdict.reason);
	},
	300_000,
);
