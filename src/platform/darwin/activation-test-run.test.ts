/**
 * The guard against a test run stealing focus: a real platform start plus an unconditional
 * activation attempt in a child process, with the frontmost app captured before and after.
 *
 * AppKit startup alone was measured harmless on 2026-12-08: `-[NSApplication isActive]` stayed
 * false after NSApplicationLoad, sharedApplication, setActivationPolicy:0 and finishLaunching.
 * The activation selector is the thief, and a window create sends it by default, so the child
 * asks for `always` on purpose. Three runs, because one clean run cannot tell a guard from a race.
 */
import { describe, expect, test } from "bun:test";

const REPO = new URL("../../..", import.meta.url).pathname;

/** A child that starts the real platform and then tries to activate, printing what it saw. */
const CHILD = `
import { captureFrontmost } from "./scripts/harness/focus.ts";
import { DarwinPlatform } from "./src/platform/darwin/platform.ts";
import { activateForWindow, appkitRaiseSends } from "./src/platform/darwin/activation.ts";

const before = await captureFrontmost();
const platform = new DarwinPlatform();
await platform.start();
let once = 0;
const raised = activateForWindow("always", () => once++, appkitRaiseSends());
const after = await captureFrontmost();
console.log("MODE=" + platform.activateMode);
console.log("RAISED=" + raised);
console.log("ONCE=" + once);
console.log("BEFORE=" + (before?.name ?? ""));
console.log("AFTER=" + (after?.name ?? ""));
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
				.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
		),
	};
}

describe("a test run never activates", () => {
	test("platform.start and an activation attempt leave the frontmost app unchanged, three runs", async () => {
		for (let run = 1; run <= 3; run++) {
			const { code, read } = await runOnce(run);
			expect({ run, code, mode: read.MODE, raised: read.RAISED, once: read.ONCE }).toEqual({
				run,
				code: 0,
				mode: "never",
				raised: "false",
				once: "0",
			});
			expect({ run, before: read.BEFORE, after: read.AFTER }).toEqual({
				run,
				before: read.BEFORE,
				after: read.BEFORE,
			});
		}
	}, 180_000);
});
