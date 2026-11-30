/**
 * The darwin shim parts were renamed from numbered to plain names. A global replace also changed a
 * *Windows* path in `scripts/windows/report.ts`: that shim keeps `10_prelude.c`, so the probe threw
 * ENOENT on Windows while every macOS gate stayed green — a text import would have failed at bundle
 * time, but this path is a string read only by the Windows smoke.
 *
 * Gate the shape that actually escaped: an explicit `src/platform/<os>/shim/…c` path in any tracked
 * text file must resolve. darwin paths are skipped here because its text imports already check them,
 * and bare `shim/x.c` mentions in docs are prose with no platform to resolve against.
 */
import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../../..");
const SHIM_PATH =
	/src\/platform\/(?:windows|linux|darwin)\/shim\/(?:[A-Za-z0-9_]+\/)*[A-Za-z0-9_]+\.c/g;
const TEXT = /\.(?:c|h|js|mjs|json|jsonc|md|mdx|ts|tsx|ya?ml)$/;

/** Explicit shim paths in one file, excluding the darwin ones covered by text imports. */
export function shimPaths(text: string): string[] {
	return [...text.matchAll(SHIM_PATH)]
		.map((match) => match[0])
		.filter((path) => !path.startsWith("src/platform/darwin/"));
}

function references(): { file: string; path: string }[] {
	const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
		.trim()
		.split("\n");
	const found: { file: string; path: string }[] = [];
	for (const file of tracked) {
		if (!TEXT.test(file) || file.startsWith("src/platform/darwin/")) continue;
		let text: string;
		try {
			text = readFileSync(join(root, file), "utf8");
		} catch {
			continue;
		}
		for (const path of shimPaths(text)) found.push({ file, path });
	}
	return found;
}

describe("shim paths outside darwin", () => {
	test("the gate sees a path built into a JS string", () => {
		const text =
			'const path = join(import.meta.dir, "../../src/platform/windows/shim/10_prelude.c");';
		expect(shimPaths(text)).toEqual(["src/platform/windows/shim/10_prelude.c"]);
		expect(shimPaths('import app from "./shim/app.c" with { type: "text" };')).toEqual([]);
	});

	test("the scan is not vacuous", () => {
		const found = references();
		expect(found.length).toBeGreaterThan(0);
		expect(found.some((ref) => ref.file === "scripts/windows/report.ts")).toBe(true);
	});

	test("every explicit non-darwin shim path resolves on disk", () => {
		for (const { file, path } of references()) {
			expect(existsSync(join(root, path)), `${file} names a missing shim: ${path}`).toBe(
				true,
			);
		}
	});
});
