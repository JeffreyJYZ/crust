/**
 * Shared between the fixture entry and the arm driver, both in the same process, so
 * the page's anchors arrive without a file round trip: the entry resolves what the
 * driver awaits, and each stage stamp lands in one marks record.
 */

/** The page's anchors, resolved by the fixture's `startup.report` command. */
export const report = Promise.withResolvers<Record<string, number>>();

const marks: Record<string, number> = {};

/** Stamp one stage in epoch ms; `processStart` is subtracted when the sample is written. */
export function mark(name: string, at = Date.now()): void {
	marks[name] = at;
}

/**
 * Webviews whose occlusion detection the entry disabled for the probe, in the
 * dev arm's shared process: the driver restores them once the wait settles. The
 * shipped entry restores its own copy before it writes the sample.
 */
export const occlusionViews: number[] = [];

/** Every stamp so far, copied so a later write cannot mutate a recorded sample. */
export function probeMarks(): Record<string, number> {
	return { ...marks };
}
