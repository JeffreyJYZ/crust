/**
 * A compiled, shipped app must reach its first frame. The startup fixture is built by the
 * repo's own `crust build` and its binary launched directly, the same artefact and path
 * `scripts/perf/startup-budget.ts` measures. It exists because the suite once passed while
 * a shipped build never painted: the entry's floating `main()` mounted its plugin after the
 * bridge snapshot, the page's first-frame report answered `unknown-command`, and no test
 * launched a compiled binary to notice.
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
		expect(run.code, run.stderr || run.stdout).toBe(0);

		const record = JSON.parse(readFileSync(sample, "utf8")) as {
			painted: boolean;
			marks: Record<string, number>;
		};
		expect(record.painted).toBe(true);
		expect(record.marks.firstRafAt).toBeGreaterThan(0);
	},
	300_000,
);
