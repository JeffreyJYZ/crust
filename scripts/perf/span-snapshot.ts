/**
 * Open an arm's measured span: spawn the conditions snapshot beside the launch, mark the span
 * start, and hand the pending snapshot back to be awaited after the paint. Awaiting the snapshot
 * first put its subprocesses in front of the bridge (19 ms in a bare launch) while the app arm ran
 * the same snapshot beside its own launch, so the two arms measured spans that began at different
 * kinds of point.
 */
import type { Conditions } from "./conditions.ts";

export function spanSnapshot(
	snapshot: () => Promise<Conditions>,
	mark: (name: string) => void,
): Promise<Conditions> {
	const pending = snapshot();
	// Attached now, so a snapshot that rejects while the launch runs is not an unhandled rejection.
	void pending.catch(() => undefined);
	mark("conditionsDone");
	return pending;
}
