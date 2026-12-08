/**
 * The runtime defers `finishLaunching` and the default bar until the first window is about to be
 * ordered front, so the first navigation is issued first. The bar must still exist before the
 * window shows, because an empty bar on a visible window is visible (measured 2026-12-08:
 * window-server pixels composite identically with the pair before or after, so only the bar's
 * presence at show time decides the order). Each check runs in a child process because the finish
 * is once per process, as NSApplication is a singleton.
 */
import { describe, expect, test } from "bun:test";

const REPO = new URL("../../..", import.meta.url).pathname;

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

describe("the launch finish waits for the first navigation", () => {
	test("a deferred start installs no bar, and the finish installs it once", async () => {
		const { code, out } = await runChild(`
			import { DarwinPlatform } from "./src/platform/darwin/platform.ts";
			import { finishAppKit } from "./src/platform/darwin/appkit.ts";
			import { shim } from "./src/platform/darwin/index.ts";
			import { liveMainMenu } from "./src/platform/darwin/menu-default.ts";
			import { cls, S } from "./src/platform/darwin/objc.ts";
			const platform = new DarwinPlatform({ finishAtFirstWindow: true });
			await platform.start();
			console.log("AT_START=" + shim().symbols.shim_menu_ready());
			console.log("BAR_AT_START=" + liveMainMenu());
			const app = S.p0(cls("NSApplication"), "sharedApplication", true);
			finishAppKit("crust-probe", app);
			console.log("AFTER=" + shim().symbols.shim_menu_ready());
			const bar = liveMainMenu();
			console.log("ITEMS=" + (bar === 0 ? -1 : S.q0(bar, "numberOfItems")));
			finishAppKit("crust-probe", app);
			console.log("SAME_BAR=" + (liveMainMenu() === bar));
			process.exit(0);
		`);
		expect(out).toContain("AT_START=0");
		expect(out).toContain("BAR_AT_START=0");
		expect(out).toContain("AFTER=1");
		const items = out
			.split("\n")
			.find((line) => line.startsWith("ITEMS="))
			?.slice("ITEMS=".length);
		expect(Number(items)).toBeGreaterThan(0);
		expect(out).toContain("SAME_BAR=true");
		expect(code).toBe(0);
	});

	test("a plain start still installs the bar immediately, the control", async () => {
		const { code, out } = await runChild(`
			import { DarwinPlatform } from "./src/platform/darwin/platform.ts";
			import { shim } from "./src/platform/darwin/index.ts";
			const platform = new DarwinPlatform();
			await platform.start();
			console.log("AT_START=" + shim().symbols.shim_menu_ready());
			process.exit(0);
		`);
		expect(out).toContain("AT_START=1");
		expect(code).toBe(0);
	});
});
