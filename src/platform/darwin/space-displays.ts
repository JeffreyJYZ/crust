/**
 * The one place that reads the display list, so the probe and a test share the exact calls.
 *
 * Every answer comes from `SLSCopyManagedDisplaySpaces`, which is per display: each managed display
 * carries its own `Current Space` and its own `Spaces`. `SLSGetActiveSpace` is a single number for
 * the whole machine and therefore cannot decide a target, because two displays show two Spaces.
 */
import type { SlsNative } from "@/cli/perf/sls-native.ts";
import { type Display, type Target, pickTarget } from "./space-target.ts";

/** Only the reads a selection needs, so a fake answers these and nothing else. */
export type Reads = Pick<
	SlsNative,
	| "sls_display_count"
	| "sls_display_current_space"
	| "sls_display_space_count"
	| "sls_display_space_id"
>;

/** Every managed display, with the Space it is showing and every Space it carries. */
export function readDisplays(sls: Reads): Display[] {
	const displays: Display[] = [];
	const count = Number(sls.sls_display_count() ?? 0);
	for (let d = 0; d < count; d += 1) {
		const current = Number(sls.sls_display_current_space(d) ?? -1n);
		const spaces: number[] = [];
		const n = Number(sls.sls_display_space_count(d) ?? 0);
		for (let s = 0; s < n; s += 1) {
			const id = Number(sls.sls_display_space_id(d, s) ?? -1n);
			if (id > 0) spaces.push(id);
		}
		displays.push({ current, spaces });
	}
	return displays;
}

/** The chosen target plus the rule that chose it, or a named refusal. */
export function chooseTarget(
	sls: Reads & Pick<SlsNative, "sls_space_window_count">,
): Target | { refused: string } {
	return pickTarget({
		displays: readDisplays(sls),
		windowsOn: (space) => Number(sls.sls_space_window_count(BigInt(space)) ?? -1),
	});
}
