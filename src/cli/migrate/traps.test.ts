import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { scanProject } from "@/cli/migrate/scan.ts";

const result = await scanProject(join(import.meta.dir, "fixtures", "traps"));
const find = (name: string) => result.findings.find((finding) => finding.electron === name);

describe("traps that waste a day", () => {
	test("a CSP meta tag is a shim that names an actionable fix", () => {
		expect(find("Content-Security-Policy.meta")?.verdict).toBe("shim");
		expect(find("Content-Security-Policy.meta")?.reason).toBe(
			"Remove the meta or add 'unsafe-inline' and move policy to security.csp",
		);
		expect(find("Content-Security-Policy.meta")?.file).toBe("index.html");
	});

	test("process.versions in a preload is a shim that reports what Bun lacks", () => {
		for (const name of ["process.versions.chrome", "process.versions.electron"]) {
			expect(find(name)?.verdict).toBe("shim");
			expect(find(name)?.reason).toContain("absent in Bun");
			expect(find(name)?.reason).toContain("process.versions.bun");
			expect(find(name)?.file).toBe("preload.js");
		}
	});

	test("window-all-closed is a rewrite, never a carried-over map", () => {
		const closed = result.findings.filter(
			(finding) => finding.electron === "window-all-closed" && finding.file === "main.js",
		);
		expect(closed.length).toBe(1);
		expect(closed[0]?.verdict).toBe("rewrite");
		expect(closed[0]?.reason).toBe(
			"listener runs before quit and cannot cancel it; crust always quits on last close",
		);
		expect(
			result.findings.some((f) => f.electron === "app.on" && f.line === closed[0]?.line),
		).toBe(false);
	});
});
