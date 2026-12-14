/**
 * The guard against a test run stealing focus: a real platform start plus an unconditional
 * activation attempt in a child process, judged by that process's own `NSRunningApplication`
 * activation state rather than by whichever app the desktop happens to show.
 *
 * The desktop's frontmost app moves whenever a human switches apps, so a launch could activate and
 * still compare equal; asking one pid for its own state catches that launch and ignores the desktop.
 *
 * AppKit startup alone was measured harmless on 2026-12-08: `-[NSApplication isActive]` stayed
 * false after NSApplicationLoad, sharedApplication, setActivationPolicy:0 and finishLaunching.
 * The activation selector is the thief, and a window create sends it by default, so the child
 * asks for `always` on purpose. Three runs, because one clean run cannot tell a guard from a race.
 */
import { describe, expect, test } from "bun:test";
import { inactiveVerdict, settleActivePid } from "./activation-state.ts";

const REPO = new URL("../../..", import.meta.url).pathname;

/** A child that starts the real platform and then tries to activate, printing what it saw. */
const CHILD = `
import { inactiveVerdict, settleActivePid } from "./src/platform/darwin/activation-state.ts";
import { DarwinPlatform } from "./src/platform/darwin/platform.ts";
import { activateForWindow, appkitRaiseSends } from "./src/platform/darwin/activation.ts";

const before = await settleActivePid(process.pid);
const platform = new DarwinPlatform();
await platform.start();
let once = 0;
const raised = activateForWindow("always", () => once++, appkitRaiseSends());
const after = await settleActivePid(process.pid);
console.log("MODE=" + platform.activateMode);
console.log("RAISED=" + raised);
console.log("ONCE=" + once);
console.log("ACTIVE_BEFORE=" + before.active);
console.log("ACTIVE_AFTER=" + after.active);
// A settled undefined fails here with its own timeout wording, not as a bare "undefined".
console.log("VERDICT=" + (inactiveVerdict([before, after]) ?? "none"));
platform.stopPump();
process.exit(0);
`;

async function runOnce(run: number): Promise<{ code: number; read: Record<string, string> }> {
	const child = Bun.spawn(["bun", "-e", CHILD], {
		cwd: REPO,
		stdout: "pipe",
		stderr: "pipe",
		// CRUST_TEST=1 is the only test marker here: NODE_ENV is moved off test on purpose, so the
		// run proves that mechanism by itself.
		env: { ...process.env, CRUST_TEST: "1", NODE_ENV: "production" },
	});
	const out = await new Response(child.stdout).text();
	const err = await new Response(child.stderr).text();
	await child.exited;
	if (child.exitCode !== 0) {
		console.log(`child ${run} exited ${child.exitCode}: ${err.slice(0, 400)}\n${out}`);
	}
	return {
		code: child.exitCode ?? -1,
		read: Object.fromEntries(
			out
				.split("\n")
				.filter((line) => line.includes("="))
				.map((line) => [
					line.slice(0, line.indexOf("=")),
					line.slice(line.indexOf("=") + 1),
				]),
		),
	};
}

describe("a test run never activates", () => {
	test("platform.start and an activation attempt leave the app itself inactive, three runs", async () => {
		for (let run = 1; run <= 3; run++) {
			const { code, read } = await runOnce(run);
			expect({
				run,
				code,
				mode: read.MODE,
				raised: read.RAISED,
				once: read.ONCE,
				before: read.ACTIVE_BEFORE,
				after: read.ACTIVE_AFTER,
				verdict: read.VERDICT,
			}).toEqual({
				run,
				code: 0,
				mode: "never",
				raised: "false",
				once: "0",
				before: "false",
				after: "false",
				verdict: "none",
			});
		}
	}, 180_000);

	test("the same assertion fails an activating or unknown launch", () => {
		expect(inactiveVerdict([{ pid: 10, active: false }])).toBeNull();
		expect(inactiveVerdict([{ pid: 10, active: true }])).toContain("10 active");
		expect(inactiveVerdict([{ pid: 10, active: undefined }])).toContain("10 unknown");
	});

	// Fake IO, no real pid: the settle waits for an answer, then judges what it settled on.
	test("the settle waits for the registration, then judges the settled answer", async () => {
		const settled = (active: boolean): string | null => inactiveVerdict([{ pid: 10, active }]);

		const direct = await settleActivePid(10, {
			read: () => true,
			deadlineMs: 40,
			intervalMs: 5,
		});
		expect([direct.active, direct.timedOut]).toEqual([true, false]);
		expect(settled(true)).toContain("10 active");

		const inactive = await settleActivePid(10, {
			read: () => false,
			deadlineMs: 40,
			intervalMs: 5,
		});
		expect([inactive.active, inactive.timedOut]).toEqual([false, false]);
		expect(settled(false)).toBeNull();

		// Unregistered at first, answered before the deadline: the wait is what makes it pass.
		const answers = [undefined, undefined, false];
		const late = await settleActivePid(10, {
			read: () => answers.shift(),
			deadlineMs: 5_000,
			intervalMs: 2,
		});
		expect([late.active, late.timedOut, answers.length]).toEqual([false, false, 0]);

		// Never registered: the deadline is named, never read as an inactive launch.
		const silent = await settleActivePid(10, {
			read: () => undefined,
			deadlineMs: 30,
			intervalMs: 5,
		});
		expect([silent.active, silent.timedOut]).toEqual([undefined, true]);
		expect(inactiveVerdict([silent])).toContain("10 unknown after");
		expect(inactiveVerdict([silent])).toContain("timeout");
	});
});
