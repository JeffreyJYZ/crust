/**
 * A compiled, shipped app must reach its first frame where a window can be drawn. The
 * startup fixture is built by the repo's own `crust build` and its binary launched
 * directly, the same artefact and path `scripts/perf/startup-budget.ts` measures. It
 * exists because the suite once passed while a shipped build never painted: the entry's
 * floating `main()` mounted its plugin after the bridge snapshot, the page's first-frame
 * report answered `unknown-command`, and no test launched a compiled binary to notice.
 *
 * Diagnostic, not a CI gate: a runner with no usable window session cannot be relied on
 * to draw a frame, so the no-frame timeout there reports a named skip and passes. The
 * registration path that actually broke is gated without pixels by the late-mount test
 * in `src/runtime-plugins-mount.test.ts`.
 */

import { afterAll, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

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

/**
 * Whether this process can put a window in front of a compositor. A CI runner is declared
 * unusable outright; elsewhere the frontmost-app probe must answer. Anything needing a
 * drawn frame skips by name where this is false, per the repo rule for GPU/desktop tests.
 */
function windowSessionUsable(): boolean {
	if (process.env.CI === "true") return false;
	const probe = Bun.spawnSync(
		[
			"osascript",
			"-e",
			'tell application "System Events" to get name of first process whose frontmost is true',
		],
		{ stdout: "pipe", stderr: "pipe", timeout: 5_000 },
	);
	return (
		probe.exitCode === 0 && new TextDecoder().decode(probe.stdout).trim().length > 0
	);
}

function paintedSample(): { painted: boolean; marks: Record<string, number> } | undefined {
	if (!existsSync(sample)) return undefined;
	try {
		return JSON.parse(readFileSync(sample, "utf8")) as {
			painted: boolean;
			marks: Record<string, number>;
		};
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
		const run = await spawnExit([binary], {
			cwd: fixture,
			env: { CRUST_STARTUP_OUT: sample, CRUST_STARTUP_LABEL: "paint-test" },
			timeoutMs: 45_000,
		});

		const record = paintedSample();
		const painted = record?.painted === true;
		if (painted) {
			expect(record?.marks.firstRafAt ?? 0).toBeGreaterThan(0);
			return;
		}

		// No first frame. The fixture entry names that case itself when its report wait
		// expires; anything else (a crash, a nonzero exit without the signature) fails
		// everywhere. With the signature and no usable window session, this machine or
		// runner simply cannot draw, so the test reports a named skip and passes: the
		// unit test in `plugins-mount.test.ts` gates the registration path that broke.
		const output = run.stderr + run.stdout;
		if (!output.includes("no first-frame report")) {
			expect(run.code, run.stderr || run.stdout).toBe(0);
		}
		if (!windowSessionUsable()) {
			console.log(
				"paint.test: SKIPPED, no usable window session on this runner " +
					"(compiled fixture produced no first frame within its timeout); " +
					"diagnostic only, not a gate",
			);
			return;
		}
		expect(run.code, run.stderr || run.stdout).toBe(0);
		expect(record?.marks.firstRafAt ?? 0).toBeGreaterThan(0);
	},
	300_000,
);
