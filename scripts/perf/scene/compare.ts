#!/usr/bin/env bun
/**
 * The command: parity first, then the post-fix sweep medians per size, with each stack's
 * between-sweep spread. Pre-fix artifacts are excluded, not ranked; the 9.2 MP pair is out of scope.
 *
 *   bun run scripts/perf/scene/compare.ts
 *
 * Exit 0 = ranked or verdicts issued, 2 = void (mismatch, stale artifacts, no readback),
 * 1 = refuse (unreadable input).
 */
import { DEFAULT_BUNDLE, resolveDefaultBundle } from "./bundle.ts";
import { compareSweepBundle } from "./sweep-verdict.ts";

export { DEFAULT_BUNDLE };

async function main(): Promise<number> {
	const paths = resolveDefaultBundle();
	if (Array.isArray(paths)) {
		console.log(paths.join("\n"));
		return 0;
	}
	const outcome = await compareSweepBundle(paths);
	console.log(outcome.lines.join("\n"));
	return outcome.code;
}

if (import.meta.main) process.exit(await main());
