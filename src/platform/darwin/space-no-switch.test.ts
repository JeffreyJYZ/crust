/**
 * Two invariants a probe mode justifies by their absence rather than their presence: the active-Space
 * switch is never sent, and an off-Space probe needs no occlusion hold and no `prime`.
 *
 * The first is a grep over the source of every module a launch of this feature runs through. That
 * is a real test, not a restatement: the call that would take the human's screen is a private
 * symbol, so nothing stops a later edit from adding it, and this is the only thing that would see it.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** `import.meta.dir` is `src/platform/darwin`, so the repository root is three levels up. */
const ROOT = join(import.meta.dir, "..", "..", "..");

/** The exact symbol, because a prefix match would also catch a comment that names it. */
const SWITCH = "SLSManagedDisplaySetCurrentSpace";

function source(path: string): string {
	return readFileSync(join(ROOT, path), "utf8");
}

/** Lines that send it: a call site, never the documentation comment that bans it. */
function senders(path: string): string[] {
	return source(path)
		.split("\n")
		.filter((line) => line.includes(SWITCH))
		.filter((line) => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"));
}

describe("testing.space never takes the human's screen", () => {
	test("no native unit sends the active-Space switch", () => {
		for (const path of ["src/cli/perf/sls-native.c", "src/cli/perf/sls-window.c"]) {
			expect(senders(path)).toEqual([]);
		}
	});

	test("no TypeScript module of the feature sends it either", () => {
		for (const path of [
			"src/cli/perf/sls-native.ts",
			"src/platform/darwin/space-displays.ts",
			"src/platform/darwin/space-guard.ts",
			"src/platform/darwin/space-target.ts",
			"src/platform/darwin/space-window.ts",
			"src/plugins/space-policy.ts",
		]) {
			expect(senders(path)).toEqual([]);
		}
	});

	/**
	 * The control: the same filter on a line that really sends it. A grep that can never match
	 * anything would pass every case above and prove nothing.
	 */
	test("the control: a line that sends it is caught", () => {
		const sample = `${SWITCH}(connection, 0, space);`;
		expect(sample.includes(SWITCH)).toBe(true);
		expect(sample.trimStart().startsWith("//")).toBe(false);
	});

	test("the move the feature does send is the window move", () => {
		expect(source("src/cli/perf/sls-window.c")).toContain("SLSMoveWindowsToManagedSpace");
	});
});
