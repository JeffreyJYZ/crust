/**
 * The baseline rewrite rule, proven without the measured module. The copy `off.test.ts` writes lives
 * at the repo root while the source it came from lives under `src/bridge/server/`, so each relative
 * specifier must resolve from the copy's own location. A fixed table failed when `enforceCapability`
 * moved to `invoke-gate.ts`; these tests pin the general rule instead, so a later split is covered
 * by the rule rather than by a new entry.
 */

import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { baselineSource } from "./baseline-source.ts";

test("every relative form becomes an absolute path from the source's own directory", () => {
	const out = baselineSource(
		[
			'import { a } from "./a.ts";',
			'import { b } from "../up/b";',
			'const c = await import("./c.ts");',
			'const d = require("./d.ts");',
			'import { e } from "@/alias/e";',
		].join("\n"),
		"/repo/src/bridge/server",
	);
	expect(out).toContain('"/repo/src/bridge/server/a.ts"');
	expect(out).toContain('"/repo/src/bridge/up/b"');
	expect(out).toContain('"/repo/src/bridge/server/c.ts"');
	expect(out).toContain('"/repo/src/bridge/server/d.ts"');
	// An alias already resolves from anywhere, so rewriting it would only add noise.
	expect(out).toContain('"@/alias/e"');
	expect(out).not.toContain('"./');
});

test("instrumentation lines are gone and a hook-free import is untouched", () => {
	const out = baselineSource(
		'import { x } from "./x.ts"; // perf-hook\nimport { y } from "./y.ts";\nexport const z = x + y;\n',
		"/repo/src",
	);
	expect(out).not.toContain("perf-hook");
	expect(out).not.toContain('"./x.ts"');
	expect(out).toContain('"/repo/src/y.ts"');
});

test("a copy written outside the source's directory still resolves its dependency", async () => {
	const root = mkdtempSync(join(tmpdir(), "crust-baseline-"));
	try {
		const sourceDir = join(root, "src", "deep");
		mkdirSync(sourceDir, { recursive: true });
		await Bun.write(join(sourceDir, "leaf.ts"), "export const leaf = 41;\n");
		const source = 'import { leaf } from "./leaf.ts";\nexport const answer = leaf + 1;\n';
		// Not the source's directory: the same gap `off.test.ts` writes its copy across.
		const copy = join(root, ".baseline.ts");
		await Bun.write(copy, baselineSource(source, sourceDir));
		const module = (await import(copy)) as { answer: number };
		expect(module.answer).toBe(42);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
