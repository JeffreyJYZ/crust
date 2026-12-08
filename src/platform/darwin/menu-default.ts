/**
 * The main menu crust installed, remembered where every install happens: `startAppKit` at launch and
 * `menu.reset()` after a caller rebuilt the bar. The menu unit only compares against it, so identity
 * never depends on the native shim being the same version as this code: a prebuilt library older
 * than an install-time mark answered "not default" for crust's own bar.
 */
import { cls, S } from "./objc.ts";

let installed = 0;

/** `-[NSApplication mainMenu]` right now, or 0 when AppKit holds no main menu. */
export function liveMainMenu(app?: number): number {
	const target = app ?? S.p0(cls("NSApplication"), "sharedApplication", true);
	if (!target) return 0;
	// No bar yet is a real answer here, and a nil pointer arrives as null, so this one
	// read uses the lenient accessor instead of the strict ptrValue.
	return S.p0Or0(target, "mainMenu");
}

/** Remember the bar an install just set; only a successful install records. */
export function recordDefaultBar(bar: number): void {
	installed = bar;
}

/** The recorded bar, 0 before any install. */
export function defaultBar(): number {
	return installed;
}
