import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { migrate } from "@/cli/migrate/index.ts";
import { jsonReport, resolveFinding, textReport } from "@/cli/migrate/report.ts";
import { scanProject } from "@/cli/migrate/scan.ts";

const dir = (name: string): string => join(import.meta.dir, "fixtures", name);
const full = await scanProject(dir("full"));
const quick = await scanProject(dir("quick-start"));

/** Capture what a handler writes, then restore the real writers. */
async function capture(
	run: () => Promise<number>,
): Promise<{ code: number; out: string; err: string }> {
	const out: string[] = [];
	const err: string[] = [];
	const log = console.log;
	const error = console.error;
	console.log = (...args: unknown[]) => void out.push(args.join(" "));
	console.error = (...args: unknown[]) => void err.push(args.join(" "));
	try {
		return { code: await run(), out: out.join("\n"), err: err.join("\n") };
	} finally {
		console.log = log;
		console.error = error;
	}
}

describe("text report", () => {
	const lines = textReport("/tmp/app", full, "darwin");

	test("prints one line per verdict with its exact shape", () => {
		expect(lines[0]).toBe("crust migrate --check /tmp/app");
		expect(lines[1]).toBe("electron        yes    main = main.js");
		expect(lines[2]).toBe(
			`findings        map ${full.findings.filter((f) => f.verdict === "map").length}   ` +
				`shim ${full.findings.filter((f) => f.verdict === "shim").length}   ` +
				`rewrite ${full.findings.filter((f) => f.verdict === "rewrite").length}`,
		);
		expect(lines[4]).toBe("");
		const rewrite = lines.find((line) => line.includes("webContents.debugger"));
		expect(rewrite).toContain("rewrite");
		expect(rewrite).toContain("Debugger access");
	});

	test("a darwin-only command says so and a win32-only lack is named", () => {
		const menu = lines.find((line) => line.includes("Menu.buildFromTemplate"));
		expect(menu).toContain("menu.setAppMenu, darwin only");
		const onWindows = textReport("/tmp/app", full, "win32");
		const sameMenu = onWindows.find((line) => line.includes("Menu.buildFromTemplate"));
		expect(sameMenu).toContain("darwin only, not on win");
		const summary = onWindows.find((line) => line.startsWith("platform"));
		const expected = full.findings.filter((finding) => {
			const resolved = resolveFinding(finding, "win32");
			return resolved.kind === "command" && resolved.current !== "real";
		}).length;
		expect(expected).toBeGreaterThan(0);
		expect(summary).toContain(`win32, ${expected} finding`);
	});

	test("a backend target prints main.ts with no platform column", () => {
		const handler = lines.find((line) => line.includes("ipcMain.handle"));
		expect(handler).toContain("app.command(...), main.ts");
		expect(handler).not.toContain("darwin");
	});
});

describe("startup page loading", () => {
	const lines = textReport("/tmp/quick", quick, "darwin");

	test("loadFile points at the config window URL with no platform column", () => {
		const finding = quick.findings.find((item) => item.electron === "BrowserWindow.loadFile");
		expect(finding?.crust).toBe("crust.config.ts windows[].url");
		const line = lines.find((item) => item.includes("BrowserWindow.loadFile"));
		expect(line).toBeString();
		expect(line).not.toContain("darwin");
		expect(line).not.toContain("navigation");
	});

	test("a startup loadURL is config while a runtime one stays darwin-only", () => {
		const loads = quick.findings.filter((item) => item.electron === "BrowserWindow.loadURL");
		expect(loads.map((item) => item.crust).sort()).toEqual([
			"crust.config.ts windows[].url",
			"navigation.loadUrl",
		]);
		const runtime = lines.find((item) => item.includes("navigation.loadUrl"));
		expect(runtime).toContain("darwin only");
	});
});

describe("json report", () => {
	const parsed = JSON.parse(jsonReport(full, "darwin"));

	test("carries the ScanResult and per-finding support", () => {
		expect(parsed.kind).toBe("electron");
		expect(parsed.main).toBe("main.js");
		expect(parsed.platform).toBe("darwin");
		const invoke = parsed.findings.find(
			(f: { electron: string }) => f.electron === "ipcRenderer.invoke",
		);
		expect(invoke.support.kind).toBe("command");
		expect(invoke.support.platforms).toHaveProperty("win32");
		const handler = parsed.findings.find(
			(f: { electron: string }) => f.electron === "ipcMain.handle",
		);
		expect(handler.support).toEqual({ kind: "backend", current: "main.ts" });
		const shim = parsed.findings.find((f: { verdict: string }) => f.verdict === "shim");
		expect(shim.support).toEqual({ kind: "none", current: "n/a" });
	});

	test("the key order is stable", () => {
		expect(Object.keys(parsed)).toEqual(["kind", "main", "platform", "findings"]);
		expect(Object.keys(parsed.findings[0])).toEqual([
			"file",
			"line",
			"snippet",
			"electron",
			"verdict",
			"reason",
			"crust",
			"target",
			"confidence",
			"support",
		]);
	});
});

describe("the command", () => {
	test("an Electron scan exits 0 and prints the report", async () => {
		const run = await capture(() => migrate({ dir: dir("full"), check: true }));
		expect(run.code).toBe(0);
		expect(run.out).toContain("crust migrate --check ");
		expect(run.err).toBe("");
	});

	test("a refusal exits 1 with the reason", async () => {
		const run = await capture(() => migrate({ dir: dir("build-artifact"), check: true }));
		expect(run.code).toBe(1);
		expect(run.err).toBe(
			"crust migrate: main resolves to a build artefact under dist/, out/ or .webpack/",
		);
	});

	test("not-electron exits 1 with the reason", async () => {
		const run = await capture(() => migrate({ dir: dir("no-electron"), check: true }));
		expect(run.code).toBe(1);
		expect(run.err).toBe("crust migrate: not an Electron project");
	});

	test("--json prints parseable output", async () => {
		const run = await capture(() => migrate({ dir: dir("full"), json: true }));
		expect(run.code).toBe(0);
		expect(JSON.parse(run.out).kind).toBe("electron");
	});
});
