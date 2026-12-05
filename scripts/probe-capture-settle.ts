/**
 * The settle half of the capture probe: wait for the page's own ready signal, apply the state's
 * transition, then poll until the window reports a stable occlusion and visibility instead of
 * sleeping a fixed time. A fixed 50 ms sleep landed inside CI's first frame, so the picture was
 * blank but the state looked settled; the poll reads what the platform reports.
 */

import { perfNative } from "@/cli/perf/perf-native.ts";
import { shim } from "@/platform/darwin/index.ts";
import { S } from "@/platform/darwin/objc.ts";

/** The window facts the probe prints beside its picture, so a blank row says why it is blank. */
export interface Facts {
	loaded: number;
	pageReady: boolean;
	visible: number;
	onActiveSpace: number;
	occlusionState: number;
	appHidden: boolean;
	collectionBehaviour: boolean;
	occlusionDetectionDisabled: boolean;
}

export interface SettleInput {
	state: string;
	win: number;
	app: number;
	loaded: number;
	space: boolean;
	quiet: boolean;
	/** The page's own `/ready` fetch; an occluded view never fires it, so the wait is capped. */
	ready: () => boolean;
}

/**
 * Move the window into the state being measured, then wait for the platform's own report to stop
 * changing. Returns the facts read after the settle, so the caller prints evidence, not timing.
 */
export async function settleState(input: SettleInput): Promise<Facts> {
	const native = perfNative();
	const { state, win, app, loaded, space, quiet } = input;
	const readyDeadline = Date.now() + 1000;
	while (!input.ready() && Date.now() < readyDeadline) await Bun.sleep(20);
	if (state === "orderedout" || state === "orderedout-plain") S.v1(win, "orderOut:", 0);
	if (state === "hidden") S.v1(app, "hide:", 0);
	const deadline = Date.now() + 2000;
	if (state === "orderedout" || state === "orderedout-plain") {
		while (Date.now() < deadline) {
			if (Number(shim().symbols.shim_window_is_visible(win) ?? -1) === 0) break;
			await Bun.sleep(20);
		}
	} else if (state === "hidden") {
		while (Date.now() < deadline) {
			if (S.b0(app, "isHidden")) break;
			await Bun.sleep(20);
		}
	} else if (win) {
		let lastSignature = "";
		let stableReads = 0;
		while (Date.now() < deadline) {
			const signature = `${Number(native.perf_occlusion_state(win))}|${Number(shim().symbols.shim_window_is_visible(win) ?? -1)}`;
			if (signature === lastSignature) {
				stableReads += 1;
				if (stableReads >= 2) break;
			} else {
				lastSignature = signature;
				stableReads = 0;
			}
			await Bun.sleep(20);
		}
	}
	return {
		loaded,
		pageReady: input.ready(),
		visible: win ? Number(shim().symbols.shim_window_is_visible(win) ?? -1) : -1,
		onActiveSpace: win ? Number(shim().symbols.shim_window_is_on_active_space(win) ?? -1) : -1,
		occlusionState: win ? Number(native.perf_occlusion_state(win)) : -1,
		appHidden: S.b0(app, "isHidden"),
		collectionBehaviour: space,
		occlusionDetectionDisabled: quiet,
	};
}
