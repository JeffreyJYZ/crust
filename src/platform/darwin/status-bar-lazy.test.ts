/**
 * `createStatusBar()` is a lazy handle: the status-bar C unit compiles and the
 * `NSStatusItem` is built on the first command, not at plugin build. Each check
 * runs in a child process because the loader records one load per process, so a
 * sibling suite that already loaded the unit would hide a regression here.
 */
import { describe, expect, test } from "bun:test";

const REPO = new URL("../../..", import.meta.url).pathname;

/** A script run in its own process, so the unit-origin record starts empty. */
async function runChild(source: string): Promise<{ code: number; out: string }> {
	const child = Bun.spawn(["bun", "-e", source], {
		cwd: REPO,
		stdout: "pipe",
		stderr: "pipe",
	});
	const out = await new Response(child.stdout).text();
	await child.exited;
	return { code: child.exitCode ?? -1, out };
}

describe("createStatusBar is lazy", () => {
	test("claiming and destroying the handle loads no native unit", async () => {
		const { code, out } = await runChild(`
			import { createStatusBar } from "./src/platform/darwin/status-bar-item.ts";
			import { unitOrigins } from "./src/platform/darwin/native-unit.ts";
			const bar = createStatusBar();
			const before = unitOrigins()["status-bar"] ?? null;
			bar.destroy();
			const after = unitOrigins()["status-bar"] ?? null;
			console.log("BEFORE=" + String(before));
			console.log("AFTER=" + String(after));
			process.exit(0);
		`);
		expect(out).toContain("BEFORE=null");
		expect(out).toContain("AFTER=null");
		expect(code).toBe(0);
	});

	test("the first command loads the unit and creates the item", async () => {
		const { code, out } = await runChild(`
			import { createStatusBar } from "./src/platform/darwin/status-bar-item.ts";
			import { unitOrigins } from "./src/platform/darwin/native-unit.ts";
			const bar = createStatusBar();
			const before = unitOrigins()["status-bar"] ?? null;
			try {
				bar.show();
				console.log("OK");
			} catch (error) {
				console.log("THREW=" + (error instanceof Error ? error.message : String(error)));
			} finally {
				bar.destroy();
			}
			const after = unitOrigins()["status-bar"] ?? null;
			console.log("BEFORE=" + String(before));
			console.log("LOADED=" + String(after !== null));
			process.exit(0);
		`);
		expect(out).toContain("BEFORE=null");
		expect(out).toContain("OK");
		expect(out).not.toContain("THREW=");
		expect(out).toContain("LOADED=true");
		expect(code).toBe(0);
	});
});
