/**
 * Keeping a budget run's samples for later rechecking. Shape chosen:
 * `--keep <dir>` on the budget CLI, an explicit directory the caller names
 * (the ledger `docs/reviews/perf/startup`, or a scratch dir). A flag with a
 * required directory, not a bare `--keep` with a built-in home, so a plain
 * run still leaves nothing behind and no run writes into the repo docs tree
 * unless asked to by name.
 *
 * What a kept run writes: every sample `measureArm` read, under its original
 * label, with `-warmup` appended for a discarded warm-up launch (the evidence
 * `roundLaunches` exists), plus one summary JSON named for the run stamp
 * carrying exactly the keys the run prints: `floor` and the whole `Budget`
 * (`appPath`, per-arm `shim`, `runs`, `load`, every p50/p95 overhead).
 * A measured sample's plain destination is its source path when the caller
 * names the samples directory itself as the keep directory, so that case
 * returns the source as the kept copy and the caller leaves it in place.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Budget } from "./startup-budget-summary.ts";

/** The kept copy's path for one sample label. */
export function keepSamplePath(keepDir: string, label: string, warmup = false): string {
	return join(keepDir, `${label}${warmup ? "-warmup" : ""}.json`);
}

/**
 * Copy one read sample into `keepDir` before its original is deleted.
 * No directory, no copy: the default run leaves nothing behind.
 */
export function keepSampleCopy(
	sourcePath: string,
	label: string,
	keepDir?: string,
	warmup = false,
): string | undefined {
	if (keepDir === undefined || keepDir === "") return undefined;
	mkdirSync(keepDir, { recursive: true });
	const dest = keepSamplePath(keepDir, label, warmup);
	if (resolve(dest) === resolve(sourcePath)) return dest;
	copyFileSync(sourcePath, dest);
	return dest;
}

/** Write the one summary JSON for a finished run, with the printed keys unchanged. */
export function writeKeepSummary(
	keepDir: string,
	stamp: string,
	summary: Budget & { floor: string },
): string {
	mkdirSync(keepDir, { recursive: true });
	const dest = join(keepDir, `startup-budget-${stamp}-summary.json`);
	writeFileSync(dest, `${JSON.stringify(summary)}\n`);
	return dest;
}
