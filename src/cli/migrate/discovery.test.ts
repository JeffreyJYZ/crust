import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { scanProject } from "@/cli/migrate/scan.ts";

const dir = (name: string): string => join(import.meta.dir, "fixtures", name);

const result = await scanProject(dir("discovery"));

describe("scanProject discovery", () => {
	test("follows a resolved glob, a file: loadURL and HTML imports", () => {
		const files = result.findings.map((finding) => finding.file);
		// two.js is reachable only through index.html's loadURL, the HTML import and a script tag.
		for (const file of [
			"sections/a.js",
			"sections/nested/b.js",
			"renderer-process/one.js",
			"renderer-process/two.js",
		])
			expect(files).toContain(file);
		expect(result.findings.some((f) => f.electron === "glob.sync")).toBe(false);
		expect(result.findings.some((f) => f.electron === "loadURL")).toBe(false);
	});

	test("classifies the collected subtree, not only the main file", () => {
		const byName = (name: string) => result.findings.find((f) => f.electron === name);
		expect(byName("ipcMain.handle")?.file).toBe("sections/a.js");
		expect(byName("shell.openExternal")?.file).toBe("sections/nested/b.js");
		expect(byName("remote")?.file).toBe("renderer-process/one.js");
		expect(byName("remote")?.verdict).toBe("rewrite");
	});
});

describe("scanProject discovery refusal", () => {
	test("an unresolved pattern admits the files it skipped", async () => {
		const result = await scanProject(dir("discovery-unresolved"));
		const glob = result.findings.find((f) => f.electron === "glob.sync");
		const url = result.findings.find((f) => f.electron === "BrowserWindow.loadURL");
		expect(glob?.verdict).toBe("shim");
		expect(glob?.reason).toContain("glob.sync pattern not resolved statically");
		expect(glob?.reason).toContain("source files not collected");
		// One row for the loadURL site: the map wins over discovery's unresolved-target shim.
		expect(url?.verdict).toBe("map");
		expect(url?.crust).toBe("window.create");
		expect(
			result.findings.filter((f) => f.line === url?.line && f.file === url.file).length,
		).toBe(1);
		expect(result.findings.some((f) => f.file === "uncollected.js")).toBe(false);
	});
});
