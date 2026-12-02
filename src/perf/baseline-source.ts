/**
 * The uninstrumented baseline source for `src/perf/off.test.ts`, kept out of the test so the rewrite
 * table stays one entry per line. The baseline is derived from the live `invoke.ts` — removing the
 * `// perf-hook` lines — so "without instrumentation" always means the same route from the same
 * source, not a remembered copy. The derived file is written at the repo root, outside
 * `src/bridge/server/`, so every relative import in `invoke.ts` must be rewritten to a path alias
 * before that file can load. Each pair is `<specifier in invoke.ts> → <alias from the baseline>`: the
 * left side is relative to `invoke.ts`, not to this module. Adding a new relative import to
 * `invoke.ts` needs a new pair below. The pairs are bare specifiers so no shipped module text looks
 * like an import of a path outside `src/`.
 */
export const BASELINE_REWRITES: readonly (readonly [string, string])[] = [
	["../../plugins/define", "@/plugins/define"],
	["../errors", "@/bridge/errors"],
	["./actions.ts", "@/bridge/server/actions.ts"],
	["./body.ts", "@/bridge/server/body.ts"],
	["./capabilities.ts", "@/bridge/server/capabilities.ts"],
	["./event-scope.ts", "@/bridge/server/event-scope.ts"],
	["./window-create-policy.ts", "@/bridge/server/window-create-policy.ts"],
	["./window-target.ts", "@/bridge/server/window-target.ts"],
	["./invoke-request.ts", "@/bridge/server/invoke-request.ts"],
];

/** Strip instrumentation lines and rewrite imports exactly as the baseline file needs them. */
export function baselineSource(source: string): string {
	let stripped = source
		.split("\n")
		.filter((line) => !line.includes("// perf-hook"))
		.join("\n");
	// Compose the import spelling; writing it out here would make the shipped-imports scan read the
	// table's relative specifiers as real imports of this module.
	const keyword = "from";
	const quote = '"';
	for (const [from, to] of BASELINE_REWRITES) {
		const needle = `${keyword} ${quote}${from}${quote}`;
		const replacement = `${keyword} ${quote}${to}${quote}`;
		stripped = stripped.replaceAll(needle, replacement);
	}
	return stripped;
}
