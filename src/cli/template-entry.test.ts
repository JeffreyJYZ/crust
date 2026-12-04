/**
 * A scaffold builds without running its entry, so a template that uses `app` without importing
 * it ships a `dist/*.app` that throws `ReferenceError: app is not defined` on open — with exit 0,
 * which is exactly what hid the `wrap` defect. This is the cheap, deterministic half of the guard:
 * every template source that touches `app.` must import `app` from `crust`. The real-run half,
 * which starts the scaffolded entry and requires the ready line, lives in `wrap-run.test.ts`.
 */

import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { describe, expect, test } from "bun:test";

const ROOT = join(import.meta.dir, "..", "..");
const TEMPLATES = join(ROOT, "templates");

/** Every `.ts`/`.tsx` under a directory, recursively. */
async function sources(dir: string): Promise<string[]> {
	const found: string[] = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...(await sources(path)));
		else if (/\.tsx?$/.test(entry.name)) found.push(path);
	}
	return found;
}

/**
 * Comments removed before matching, so a doc comment that mentions `app.id` is not read as a
 * use. `//` after a `:` is a URL scheme (`https://`), not a comment, so it is left alone.
 */
function stripComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** `app.` used as a value, not a config key (`app:`), a property (`config.app.`) or a string. */
const USES_APP = /(^|[\s;{}])app\s*\./m;

/** An import from `crust` that binds `app`. */
const IMPORTS_APP = /import\s*\{[\s\S]*?\bapp\b[\s\S]*?\}\s*from\s*["']crust["']/;

describe("every template entry that uses app imports it", () => {
	test("the template tree has source files to check", async () => {
		expect((await sources(TEMPLATES)).length).toBeGreaterThan(0);
	});

	test("no template source uses app without importing it from crust", async () => {
		const offenders: string[] = [];
		for (const file of await sources(TEMPLATES)) {
			const text = stripComments(await readFile(file, "utf8"));
			if (USES_APP.test(text) && !IMPORTS_APP.test(text)) {
				offenders.push(relative(ROOT, file));
			}
		}
		// The diff names every offender, so a failure says which file to fix.
		expect(offenders).toEqual([]);
	});
});
