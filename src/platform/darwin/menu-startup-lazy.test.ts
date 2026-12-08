/**
 * `platform.start()` installs the default bar in the main shim, and the identity mark rides on
 * that install, so the `crust:menu` unit must stay unloaded until a menu command needs it. Each
 * check runs in a child process because the loader records one load per process, so a sibling
 * suite that already loaded the unit would hide a regression here.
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

describe("platform.start is lazy about the menu unit", () => {
	test("installing the default bar loads no menu unit, and isDefault still answers", async () => {
		const { code, out } = await runChild(`
			import { DarwinPlatform } from "./src/platform/darwin/platform.ts";
			import { unitOrigins } from "./src/platform/darwin/native-unit.ts";
			import { shim } from "./src/platform/darwin/index.ts";
			const platform = new DarwinPlatform();
			await platform.start();
			console.log("MENU_LOADED=" + (unitOrigins()["menu"] !== undefined));
			console.log("READY=" + shim().symbols.shim_menu_ready());
			const { darwinMenuAdapter } = await import("./src/platform/darwin/menu-api.ts");
			const adapter = darwinMenuAdapter();
			console.log("DEFAULT=" + adapter.isDefault?.());
			adapter.setAppMenu([{ label: "Only", id: "only", key: "", modifiers: [], separator: false }]);
			console.log("CALLER=" + adapter.isDefault?.());
			adapter.reset();
			console.log("RESET=" + adapter.isDefault?.());
			process.exit(0);
		`);
		expect(out).toContain("MENU_LOADED=false");
		expect(out).toContain("READY=1");
		expect(out).toContain("DEFAULT=true");
		expect(out).toContain("CALLER=false");
		expect(out).toContain("RESET=true");
		expect(code).toBe(0);
	});
});
