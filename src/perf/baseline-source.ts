/**
 * The uninstrumented baseline source for `src/perf/off.test.ts`, kept out of the test so the rewrite
 * table stays one entry per line. The baseline is derived from the live `invoke.ts` — removing the
 * `// perf-hook` lines — so "without instrumentation" always means the same route from the same
 * source, not a remembered copy. The derived file is written at the repo root, outside
 * `src/bridge/server/`, so every relative import in `invoke.ts` must be rewritten to a path alias
 * before that file can load. Adding a new relative import to `invoke.ts` needs a new pair below.
 */
export const BASELINE_REWRITES: readonly (readonly [string, string])[] = [
	['from "../../plugins/define"', 'from "@/plugins/define"'],
	['from "../errors"', 'from "@/bridge/errors"'],
	['from "./actions.ts"', 'from "@/bridge/server/actions.ts"'],
	['from "./body.ts"', 'from "@/bridge/server/body.ts"'],
	['from "./capabilities.ts"', 'from "@/bridge/server/capabilities.ts"'],
	['from "./window-create-policy.ts"', 'from "@/bridge/server/window-create-policy.ts"'],
	['from "./invoke-request.ts"', 'from "@/bridge/server/invoke-request.ts"'],
];

/** Strip instrumentation lines and rewrite imports exactly as the baseline file needs them. */
export function baselineSource(source: string): string {
	let stripped = source
		.split("\n")
		.filter((line) => !line.includes("// perf-hook"))
		.join("\n");
	for (const [from, to] of BASELINE_REWRITES) stripped = stripped.replaceAll(from, to);
	return stripped;
}
