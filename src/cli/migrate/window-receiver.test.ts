import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Finding } from "@/cli/migrate/project.ts";
import { resolveFinding, textReport } from "@/cli/migrate/report.ts";
import { scanProject } from "@/cli/migrate/scan.ts";

const dir = join(import.meta.dir, "fixtures", "window-receiver");
const result = await scanProject(dir);
const platform: NodeJS.Platform[] = ["darwin", "win32", "linux"];

function lineOf(needle: string): number {
	const text = readFileSync(join(dir, "main.js"), "utf8");
	const index = text.split(/\r?\n/).findIndex((line) => line.includes(needle));
	if (index < 0) throw new Error(`missing ${needle}`);
	return index + 1;
}

function at(needle: string): Finding[] {
	return result.findings.filter(
		(finding) => finding.file === "main.js" && finding.line === lineOf(needle),
	);
}

describe("a loadURL receiver decides the mapping", () => {
	test("a window constructed here maps to window.create on all three platforms", () => {
		const rows = at("modal.loadURL");
		expect(rows.length).toBe(1);
		const [created] = rows;
		expect(created?.verdict).toBe("map");
		expect(created?.crust).toBe("window.create");
		expect(created?.target).toBe("command");
		for (const name of platform) {
			const resolved = resolveFinding(created as Finding, name);
			expect(resolved.kind).toBe("command");
			expect(resolved.current, `${name}`).toBe("real");
		}
	});

	test("an existing window stays a darwin-only navigation", () => {
		for (const needle of ["win.loadURL(url)", "existing.loadURL"]) {
			const rows = at(needle);
			expect(rows.length).toBe(1);
			expect(rows[0]?.crust).toBe("navigation.loadUrl");
			expect(resolveFinding(rows[0] as Finding, "darwin").current).toBe("real");
			expect(resolveFinding(rows[0] as Finding, "win32").current).toBe("none");
		}
		const line = textReport(dir, result, "darwin").find((row) =>
			row.includes("navigation.loadUrl"),
		);
		expect(line).toContain("navigation.loadUrl, darwin only");
	});

	test("an undecidable receiver is a shim naming both options", () => {
		const rows = at("getWindow(receiver).loadURL");
		expect(rows.length).toBe(1);
		expect(rows[0]?.verdict).toBe("shim");
		expect(rows[0]?.reason).toContain("window.create");
		expect(rows[0]?.reason).toContain("navigation.loadUrl");
	});

	test("no call is reported twice", () => {
		const groups = new Map<string, number>();
		for (const finding of result.findings) {
			const key = `${finding.file}:${finding.line}:${finding.electron.split(".").at(-1)}`;
			groups.set(key, (groups.get(key) ?? 0) + 1);
		}
		expect([...groups.entries()].filter(([, count]) => count > 1)).toEqual([]);
	});
});
