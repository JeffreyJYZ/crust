/**
 * The recording fake `crust:accessibility`'s suites share: every method records what was asked, so "it
 * returned ok" cannot hide a call never made. Split out so the page-facing suite and the refusal one
 * name one copy.
 */

import type { AccessibilityAdapter } from "@/plugins/accessibility-types.ts";
import { AX_STATUS } from "@/plugins/accessibility-types.ts";

export interface Recorded {
	adapter: AccessibilityAdapter;
	calls: string[];
}

/** A fake that records what was asked, so "it returned ok" cannot hide a call never made. */
export function fake(overrides: Partial<AccessibilityAdapter> = {}): Recorded {
	const calls: string[] = [];
	const adapter: AccessibilityAdapter = {
		trusted: () => {
			calls.push("trusted");
			return true;
		},
		prompt: () => {
			calls.push("prompt");
			return false;
		},
		elementCount: () => {
			calls.push("elementCount");
			return { count: 1, status: AX_STATUS.counted, reason: "one child" };
		},
		announce: (text, priority) => {
			calls.push(`announce:${priority}:${text}`);
			return { announced: true, reason: "posted" };
		},
		title: (text, label) => {
			calls.push(`title:${label ?? ""}:${text}`);
			return { titled: true, reason: "applied" };
		},
		focus: (label) => {
			calls.push(`focus:${label ?? ""}`);
			return { focused: true, reason: "moved" };
		},
		...overrides,
	};
	return { adapter, calls };
}
