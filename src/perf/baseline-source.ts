/**
 * The uninstrumented baseline source for `src/perf/off.test.ts`, kept out of the test so the rewrite
 * stays one rule. The baseline is derived from the live `invoke.ts`, removing the `// perf-hook`
 * lines, so "without instrumentation" always means the same route from the same source, not a
 * remembered copy.
 *
 * The derived file is written at the repo root, outside `src/bridge/server/`, so a relative import
 * in `invoke.ts` has no target from there. Every relative specifier is therefore resolved against
 * the directory of the module it was written in and emitted as an absolute path: a copy placed
 * anywhere resolves the same graph, including a dependency the module gains in a later split, which
 * is what a fixed rewrite table could not promise (`enforceCapability` moving to `invoke-gate.ts`
 * broke the table this replaced). Aliases such as `@/logging/logger` are already absolute in
 * effect and are left untouched, so no shipped module text names a path outside `src/`.
 */
import { resolve } from "node:path";

/**
 * A relative specifier in any form Bun loads: `from "./x"`, `import("./x")` and `require("./x")`.
 * The leading word and its spacing are captured so the replacement keeps the original spelling.
 */
const RELATIVE_SPECIFIER = /((?:\bfrom|\bimport|\brequire)\s*\(?\s*)(["'])(\.{1,2}\/[^"']*)\2/g;

/**
 * Strip instrumentation lines and resolve every relative import against `fromDir`, the directory of
 * the module the source came from. `fromDir` is a parameter rather than assumed, so a second
 * measured module needs no new entry anywhere.
 */
export function baselineSource(source: string, fromDir: string): string {
	const stripped = source
		.split("\n")
		.filter((line) => !line.includes("// perf-hook"))
		.join("\n");
	return stripped.replace(
		RELATIVE_SPECIFIER,
		(_match, lead: string, quote: string, specifier: string) =>
			`${lead}${quote}${resolve(fromDir, specifier)}${quote}`,
	);
}
