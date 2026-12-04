/**
 * The native half of `crust:testing`: `clickWindow` posts a mouse down/up into the window's own
 * surface and answers the surface's URL before and after.
 *
 * The point is in window coordinates, so the caller converts from the page's CSS pixels. A point
 * outside the surface is refused before any event is built, and a label that names no open window
 * is `unknown-window` — the same code the page commands speak.
 */

import { CrustError } from "../bridge/errors";
import { notImplemented } from "./define";
import type {
	TestingAdapter,
	TestingFailure,
	TestingMakeKeyArgs,
	TestingWindowClickArgs,
	WindowClickResult,
} from "./testing-types";
import type { MakeKeyResult } from "./testing-click-types";

/** The native calls the command needs; a platform without them refuses by name. */
export const CLICK_REQUIRES = "testing.clickWindow: windowBounds + clickWindow";
export const MAKE_KEY_REQUIRES = "testing.makeKey: crust_click_make_key + crust_click_is_key";

export function missingClick() {
	return notImplemented(
		`crust: testing.clickWindow needs ${CLICK_REQUIRES}. ` +
			"Pass a TestingAdapter with both, or install the darwin adapter with setTestingAdapter.",
		CLICK_REQUIRES,
	);
}

export function missingMakeKey() {
	return notImplemented(
		`crust: testing.makeKey needs ${MAKE_KEY_REQUIRES}. ` +
			"Pass a TestingAdapter with makeKey, or install the darwin adapter with setTestingAdapter.",
		MAKE_KEY_REQUIRES,
	);
}

/** A point outside the surface is a caller bug, never a click at a clamped position. */
function outside(x: number, y: number, bounds: { width: number; height: number }): boolean {
	return x < 0 || y < 0 || x > bounds.width || y > bounds.height;
}

export function windowCommands(native: () => TestingAdapter | undefined) {
	return {
		clickWindow: async (
			args: TestingWindowClickArgs,
		): Promise<WindowClickResult | TestingFailure | ReturnType<typeof notImplemented>> => {
			const x = args?.x;
			const y = args?.y;
			if (
				typeof x !== "number" ||
				typeof y !== "number" ||
				!Number.isFinite(x) ||
				!Number.isFinite(y)
			) {
				throw new CrustError("bad-request", "testing.clickWindow needs numeric { x, y }");
			}
			const adapter = native();
			if (
				!adapter ||
				typeof adapter.clickWindow !== "function" ||
				typeof adapter.windowBounds !== "function"
			)
				return missingClick();
			let bounds: { width: number; height: number } | null;
			try {
				bounds = adapter.windowBounds(args?.label);
			} catch (error) {
				return {
					ok: false,
					code: "unknown-window",
					message: error instanceof Error ? error.message : String(error),
				};
			}
			if (bounds === null) {
				return {
					ok: false,
					code: "unknown-window",
					message: `crust: testing.clickWindow: no open window ${JSON.stringify(args?.label ?? "")}`,
				};
			}
			if (outside(x, y, bounds)) {
				return {
					ok: false,
					code: "bad-request",
					message: `crust: testing.clickWindow: ${x},${y} is outside the surface (${bounds.width}x${bounds.height})`,
				};
			}
			return adapter.clickWindow(args?.label, x, y);
		},
		makeKey: async (
			args: TestingMakeKeyArgs,
		): Promise<MakeKeyResult | TestingFailure | ReturnType<typeof notImplemented>> => {
			const adapter = native();
			if (!adapter || typeof adapter.makeKey !== "function") return missingMakeKey();
			try {
				return await adapter.makeKey(args?.label);
			} catch (error) {
				return {
					ok: false,
					code: "unknown-window",
					message: error instanceof Error ? error.message : String(error),
				};
			}
		},
	};
}