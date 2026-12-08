/**
 * A pump started before any window must not outlive its launch. The pump's timer is the only
 * handle keeping the process alive (it is deliberately not unref'd: a live app stays alive on
 * it), so once `beginLaunch`'s stop runs the event loop must be empty and the child must end by
 * itself. Only a process can prove that, so this spawns one: the child starts the real platform
 * and the early pump, ticks with no window at all, stops, prints, and calls no `process.exit`.
 * Without the stop the same child runs until killed (measured), which is the bug this pins.
 */
import { describe, expect, test } from "bun:test";

const REPO = new URL("../../..", import.meta.url).pathname;
/** Generous against a loaded runner, far below a hung child: the measured clean exit is 0.26 s. */
const BOUND_MS = 5000;

const CHILD = `
process.env.CRUST_TEST = "1";
const { DarwinPlatform } = await import("./src/platform/darwin/platform.ts");
const { beginLaunch } = await import("./src/app-launch.ts");

const platform = new DarwinPlatform({
	appName: "pump-exit",
	activate: "never",
	finishAtFirstWindow: true,
});
await platform.start();
const stop = await beginLaunch(platform);
await new Promise((done) => setTimeout(done, 120));
const ticks = platform.ticks;
stop();
console.log("TICKS=" + ticks);
console.log("PUMPING=" + platform.pumping);
// No process.exit on purpose: the process must end because the stopped pump left no handle.
`;

describe("the launch pump", () => {
	test.skipIf(process.platform !== "darwin")(
		"stops with the launch, so a window-less process exits on its own",
		async () => {
			const child = Bun.spawn(["bun", "-e", CHILD], {
				cwd: REPO,
				stdout: "pipe",
				stderr: "pipe",
				env: { ...process.env, CRUST_TEST: "1" },
			});
			const killer = setTimeout(() => child.kill(), BOUND_MS);
			const started = performance.now();
			const out = await new Response(child.stdout).text();
			const err = await new Response(child.stderr).text();
			const code = await child.exited;
			const elapsed = performance.now() - started;
			clearTimeout(killer);
			if (code !== 0) console.log(`child exited ${code}: ${err.slice(0, 400)}\n${out}`);
			const ticks = Number(/TICKS=(\d+)/.exec(out)?.[1] ?? 0);
			expect(ticks).toBeGreaterThan(0);
			expect(out).toContain("PUMPING=false");
			expect(code).toBe(0);
			expect(elapsed).toBeLessThan(BOUND_MS);
		},
		20_000,
	);
});
