/** Process gate for a recorder run. Reuses the harness snapshot; no second pgrep scanner. */

import { snapshot, type Conditions } from "../../../scripts/perf/conditions.ts";

export { snapshot };
export type { Conditions };

export interface ProcessGate {
	before: number;
	after: number;
	ok: boolean;
	text: string;
}

/** The recorder launches in-process, so a risen count means a child outlived its `finally`. */
export function processGate(before: Conditions, after: Conditions): ProcessGate {
	const leaked = after.probePids.filter((pid) => !before.probePids.includes(pid));
	const extra = after.probePids.length - before.probePids.length;
	const ok = after.bunProcesses <= before.bunProcesses && extra <= 0 && leaked.length === 0;
	return {
		before: before.bunProcesses,
		after: after.bunProcesses,
		ok,
		text:
			`perf processes: bun ${before.bunProcesses} -> ${after.bunProcesses} ` +
			`probe ${before.probePids.length} -> ${after.probePids.length} ` +
			`leaked=${leaked.length} ${ok ? "PASS" : "FAIL"}`,
	};
}
