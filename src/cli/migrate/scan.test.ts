import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Finding } from "@/cli/migrate/project.ts";
import { scanProject } from "@/cli/migrate/scan.ts";

const dir = (name: string): string => join(import.meta.dir, "fixtures", name);

function lineOf(name: string, rel: string, needle: string): number {
	const text = readFileSync(join(dir(name), rel), "utf8");
	const index = text.split(/\r?\n/).findIndex((line) => line.includes(needle));
	if (index < 0) throw new Error(`missing ${needle} in ${rel}`);
	return index + 1;
}

function one(findings: Finding[], electron: string): Finding {
	const match = findings.find((finding) => finding.electron === electron);
	if (!match) throw new Error(`missing finding ${electron}`);
	return match;
}

const fullResult = await scanProject(dir("full"));
const frameworkResult = await scanProject(dir("frameworks"));

describe("scanProject on a literal-channel Electron app", () => {
	const result = fullResult;
	const findings = result.findings;

	test("reports an Electron main and every verdict class", () => {
		expect(result.kind).toBe("electron");
		expect(result.main).toBe("main.js");
		for (const verdict of ["map", "shim", "rewrite"])
			expect(findings.some((finding) => finding.verdict === verdict)).toBe(true);
	});

	test("uses real line numbers and trimmed snippets", () => {
		const handler = one(findings, "ipcMain.handle");
		expect(handler.line).toBe(lineOf("full", "main.js", 'ipcMain.handle("greet"'));
		const rendererRequire = one(findings, "renderer.require");
		expect(rendererRequire.line).toBe(lineOf("full", "renderer.js", 'require("electron")'));
		expect(handler.snippet).toBe('ipcMain.handle("greet", () => "hello");');
		for (const finding of findings) {
			expect(finding.snippet).toBe(finding.snippet.trim());
			expect(finding.snippet.length).toBeLessThanOrEqual(120);
			expect(finding.line).toBeGreaterThan(0);
		}
	});

	test("maps literal IPC, windows, dialogs and shell links", () => {
		expect(one(findings, "ipcMain.handle").crust).toBe("app.command(...)");
		expect(one(findings, "ipcMain.handle").target).toBe("backend");
		expect(one(findings, "ipcRenderer.invoke").crust).toBe("app.invoke");
		expect(one(findings, "ipcRenderer.invoke").target).toBe("command");
		expect(one(findings, "BrowserWindow").crust).toBe("crust.config.ts windows[]");
		expect(one(findings, "BrowserWindow").target).toBeUndefined();
		expect(one(findings, "app.on").crust).toBe("app.on(...)");
		expect(one(findings, "app.on").target).toBe("backend");
		expect(one(findings, "shell.openExternal").crust).toBe("opener.openUrl");
		expect(one(findings, "dialog.showOpenDialog").crust).toBe("dialog.openPanel");
		expect(one(findings, "dialog.showSaveDialog").crust).toBe("dialog.savePanel");
		expect(one(findings, "app.getPath").crust).toBe("os.paths");
	});

	test("shims windows features without a target and rewrites unsafe renderer code", () => {
		for (const electron of [
			"webPreferences.partition",
			"printToPDF",
			"setZoomFactor",
			"ipcRenderer.sendSync",
			"BrowserView",
			"executeJavaScript",
		])
			expect(one(findings, electron).verdict).toBe("shim");
		for (const electron of [
			"webPreferences.nodeIntegration",
			"renderer.require",
			"remote",
			"webContents.debugger",
		])
			expect(one(findings, electron).verdict).toBe("rewrite");
		for (const finding of findings) {
			if (finding.verdict === "map") expect(finding.crust).toBeString();
			else expect(finding.crust).toBeUndefined();
			expect(finding.reason.length).toBeGreaterThan(0);
			expect(finding.confidence).toBeOneOf(["high", "medium", "low"]);
		}
	});

	test("two different symbols on one line keep both rows", () => {
		const line = lineOf("full", "main.js", "webPreferences");
		const rows = findings.filter(
			(finding) => finding.file === "main.js" && finding.line === line,
		);
		expect(rows.map((finding) => finding.electron).sort()).toEqual([
			"webPreferences.nodeIntegration",
			"webPreferences.partition",
		]);
	});

	test("finds push on both sides and says it needs a plugin", () => {
		expect(one(findings, "webContents.send").reason).toBe(
			"Push needs a plugin, not an app command",
		);
		expect(one(findings, "ipcRenderer.on").reason).toBe(
			"Push needs a plugin, not an app command",
		);
	});
});

describe("scanProject on framework layers over Electron IPC", () => {
	const result = frameworkResult;
	const findings = result.findings;

	test("counts the hidden Rpc.make channels on every Effect site", () => {
		const effect = findings.filter((finding) => finding.electron.startsWith("Effect."));
		expect(effect.length).toBe(5);
		for (const finding of effect)
			expect(finding.reason).toBe("Effect RpcServer: 3 channels not enumerable");
		expect(findings.filter((f) => f.electron === "Effect.Rpc.make").length).toBe(3);
		expect(one(findings, "Effect.Rpc.make").file).toBe("protocol.js");
	});

	test("a non-literal channel is a shim that states the hidden count", () => {
		const dynamic = one(findings, "ipcRenderer.invoke.dynamicChannel");
		expect(dynamic.verdict).toBe("shim");
		expect(dynamic.reason).toBe(
			"Channel is not a literal; 3 Rpc.make channels and 2 trpc procedures not enumerated",
		);
		expect(one(findings, "ipcMain.handle").crust).toBe("app.command(...)");
	});

	test("reports trpc and comlink layers instead of staying silent", () => {
		expect(findings.filter((f) => f.electron === "electron-trpc").length).toBe(1);
		expect(one(findings, "electron-trpc").reason).toBe(
			"electron-trpc: 2 procedures not enumerable",
		);
		expect(findings.filter((f) => f.electron === "comlink").length).toBe(2);
		expect(one(findings, "comlink").reason).toBe("comlink: 2 endpoints not enumerable");
	});
});

describe("scanProject passthrough", () => {
	test("a refusal carries its exact reason and no findings", async () => {
		const result = await scanProject(dir("build-artifact"));
		expect(result).toEqual({
			kind: "refused",
			refusal: "main resolves to a build artefact under dist/, out/ or .webpack/",
			findings: [],
		});
	});

	test("a project with no Electron is not-electron and does not throw", async () => {
		const result = await scanProject(dir("no-electron"));
		expect(result).toEqual({ kind: "not-electron", findings: [] });
	});
});
