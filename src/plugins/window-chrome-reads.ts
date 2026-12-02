/**
 * The payload and refusal half of the window chrome commands, split from `window-chrome.ts` for the
 * line cap. A payload is whatever the bridge parsed, so every value is read here and refused by name
 * rather than clamped or passed through.
 */

import { WINDOW_CURSORS, type WindowCursor } from "./window-chrome-types.ts";
import type { WindowFailure } from "./window-types.ts";

export type Read<Value> = { ok: true; value: Value } | { ok: false; failure: WindowFailure };

/** Refused, not clamped: 1.5 or -0.2 is a page bug a silently clipped window hides. */
export function readOpacity(args: unknown, command = "setOpacity"): Read<number> {
	const value =
		typeof args === "object" && args !== null ? (args as { value?: unknown }).value : undefined;
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
		return {
			ok: false,
			failure: {
				ok: false,
				code: "invalid-value",
				message:
					`crust: window.${command} value must be a number from 0 to 1, got ` +
					`${JSON.stringify(value)} in ${JSON.stringify(args)}`,
			},
		};
	}
	return { ok: true, value };
}

/** A name outside `WINDOW_CURSORS` would leave the pointer untouched, so it is refused. */
export function readCursor(args: unknown): Read<WindowCursor> {
	const cursor =
		typeof args === "object" && args !== null
			? (args as { cursor?: unknown }).cursor
			: undefined;
	if (typeof cursor !== "string" || !(WINDOW_CURSORS as readonly string[]).includes(cursor)) {
		return {
			ok: false,
			failure: {
				ok: false,
				code: "invalid-value",
				message:
					`crust: window.setCursor cursor must be one of ${WINDOW_CURSORS.join(", ")}, got ` +
					`${JSON.stringify(cursor)} in ${JSON.stringify(args)}`,
			},
		};
	}
	return { ok: true, value: cursor as WindowCursor };
}

/** A getter that answered nothing is an adapter bug, not an absent window. */
export function noOpacity(label: string): WindowFailure {
	return {
		ok: false,
		code: "handler-error",
		message: `crust: window.opacity got no alpha back for ${JSON.stringify(label)}`,
		label,
	};
}

export function unknownChromeAdapter(command: string, member: string): WindowFailure {
	return {
		ok: false,
		code: "unknown-adapter",
		message:
			`crust: this window adapter does not implement ${member}, which window.${command} needs. ` +
			"On macOS darwinWindowAdapter(platform) supplies it from window-chrome-adapter.ts.",
	};
}
