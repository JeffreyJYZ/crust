/**
 * The proof `crust wrap` never had: a scaffolded app must actually start. `bun run build` only
 * packages the entry, so a `ReferenceError` in `main.ts` shipped a `dist/*.app` that crashed on
 * open with exit 0. This scaffolds with the real CLI, runs the scaffolded entry through the real
 * runtime, and requires the `  window    open` line the template prints from `app.on("ready")`.
 *
 * A `ReferenceError` prints to stderr and the runtime never reaches ready: `probe` never sees the
 * line, `matched` stays null, and the test fails. The run is bounded, kills its process group, and
 * counts survivors before and after.
 *
 * The scratch app carries `testing: { activation: "none" }`, so the launch sends no activation
 * selector and never takes the screen, the offscreen path, not a restore step. The test asserts the
 * frontmost app is the same before and after, so a regression that activates is caught by name.
 */

import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, expect, test } from "bun:test";
import { captureFrontmost, probe, runCommand, survivorsOf } from "../../scripts/e2e-harness.ts";

const REPO = resolve(import.meta.dir, "..", "..");
const CLI = join(REPO, "src/cli/index.ts");
const RUNTIME = join(REPO, "src/runtime.ts");

/** Scratch dirs, removed after the run whether it passed or threw. */
const scratch: string[] = [];

afterEach(async () => {
	for (const dir of scratch.splice(0)) await rm(dir, { recursive: true, force: true });
});

test.skipIf(process.platform !== "darwin")(
	"a scaffolded wrap app starts and reaches ready without taking focus",
	async () => {
		const dir = await mkdtemp(join(tmpdir(), "crust-wrap-run-"));
		scratch.push(dir);
		// Scaffold with the actual CLI, not the `wrap()` function: the command path is
		// what a user runs, and a template defect has to survive that path to matter.
		const made = await runCommand(
			[
				process.execPath,
				CLI,
				"wrap",
				"https://example.invalid",
				"--name",
				"hn",
				"--dir",
				dir,
			],
			REPO,
			{ timeoutMs: 60_000 },
		);
		expect([made.code, made.ended]).toEqual([0, "exit"]);

		const app = join(dir, "hn");
		// The scaffold pins `link:` to this checkout; a symlink resolves the same
		// single realpath without a `bun install` that would rewrite the lockfile.
		await mkdir(join(app, "node_modules"), { recursive: true });
		await symlink(REPO, join(app, "node_modules", "crust"), "dir");

		// The offscreen mechanism: `testing.activation: "none"` makes the launch send
		// no activation selector, so the window never comes to the front. The id gets a
		// per-run suffix because the single-instance lock, the bridge port and the state
		// root are all keyed on it: without that, a crust app already running on this
		// machine takes the launch and the probe never sees a fresh window.
		const configPath = join(app, "crust.config.ts");
		const scaffolded = await Bun.file(configPath).text();
		const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
		await Bun.write(
			configPath,
			scaffolded
				.replace(
					"export default {",
					'export default {\n\ttesting: { activation: "none" },',
				)
				.replace(/app: \{ id: "([^"]+)"/, (_match, id: string) => `app: { id: "${id}-${suffix}"`),
		);

		const before = await survivorsOf(dir);
		// Captured immediately before the launch, so the assertion covers the window
		// create itself and not the scaffold that precedes it.
		const frontmost = await captureFrontmost();
		const run = await probe({
			command: [
				process.execPath,
				RUNTIME,
				"--config",
				configPath,
				"--entry",
				join(app, "main.ts"),
			],
			cwd: app,
			// The template's own ready line: it only prints if `app` was imported
			// and `app.run()` reached the platform's ready emit.
			match: /window\s+open/,
			timeoutMs: 20_000,
		});
		const after = await survivorsOf(dir);
		const frontmostAfter = await captureFrontmost();

		if (run.matched === null) {
			console.log(`scaffolded entry never reached ready; ended ${run.ended}`);
			console.log(run.stdout);
			console.log(run.stderr);
		}
		expect([before.length, run.matched === null, after.length]).toEqual([0, false, 0]);
		expect(run.matched).not.toBeNull();
		// The window opened offscreen: whoever was in front still is.
		expect(frontmostAfter?.name).toBe(frontmost?.name);
		expect(frontmostAfter?.fullscreen).toBe(frontmost?.fullscreen);
	},
	// The probe's own deadline is 20 s and a cold `osascript` can add seconds; the
	// 5 s default would report a slow run as the failure it is meant to catch.
	60_000,
);
