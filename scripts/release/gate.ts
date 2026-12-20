/**
 * The fast half of the gate. e2e suites need a desktop session and minutes; they
 * are run by hand before a release, and CI runs them on every PR.
 */
import { fail, shAll, step } from "./git.ts";

/**
 * The summary matters more than the last line: a test that prints to stdout
 * leaves its own output after bun's totals, and "before true" is not a verdict.
 */
const SUMMARIES = [
	[
		"check",
		["bun", "check"],
		(out: string) => out.split("\n").find((row) => row.includes("No type errors")) ?? "ok",
	],
	[
		// Bun 1.5's built-in linter over src and scripts: warnings are advisory and exit
		// 0, errors fail, and shAll captures the warning list so the release log stays a
		// summary instead of 325 advisory rows. bunfig.toml ignores the migrate fixtures.
		"lint",
		["bun", "run", "lint"],
		(out: string) => out.split("\n").find((row) => row.includes("Linted")) ?? "ok",
	],
	[
		"test",
		["bun", "run", "test"],
		(out: string) => {
			// bun test paints its totals, and the escape codes sit between the count and
			// the word often enough that a raw match reports "? passed", which is how a
			// release log claimed nothing at all about the suite it had just run.
			// The runner does two passes (serial, then parallel), so the transcript
			// carries two totals blocks; the last pass is the parallel one and holds
			// the real count. Failure counts are summed across passes because the two
			// sets of files are disjoint, so a failure in either pass must show.
			const plain = out.replaceAll(/\u001b\[[0-9;]*m/g, "");
			const passMatches = [...plain.matchAll(/(\d+)\s+pass/g)];
			const failMatches = [...plain.matchAll(/(\d+)\s+fail/g)];
			if (
				passMatches.length === 0 ||
				failMatches.length === 0 ||
				passMatches.length !== failMatches.length
			) {
				return `ran, totals not parsed (exit 0)`;
			}
			const passes = passMatches.map((match) => Number(match[1]));
			const fails = failMatches.map((match) => Number(match[1]));
			if (passes.some(Number.isNaN) || fails.some(Number.isNaN)) {
				return `ran, totals not parsed (exit 0)`;
			}
			const passed = passes[passes.length - 1];
			const failed = fails.reduce((total, value) => total + value, 0);
			return `${passed} passed, ${failed} failed`;
		},
	],
	[
		// The installed tarball is the only surface a user receives. `crust --help` imports every
		// CLI module, so a specifier that resolves only in this checkout fails here, before a
		// version bump or tag turns the broken package into a release.
		"verify:package",
		["bun", "run", "verify:package"],
		(out: string) => out.split("\n").find((row) => row.includes("verify-package:")) ?? "ok",
	],
	[
		// The committed SKILL.md is an installable deliverable, not a generated file.
		"skill:check",
		["bun", "run", "skill:check"],
		(out: string) => out.trim() || "ok",
	],
] as const;

export async function gate(): Promise<void> {
	for (const [label, cmd, summarise] of SUMMARIES) {
		try {
			// `bun test` writes its totals to stderr, so stdout alone leaves `? passed`.
			const out = await shAll([...cmd]);
			step(label, summarise(out));
		} catch (error) {
			fail(label, error instanceof Error ? error.message : String(error));
		}
	}
}
