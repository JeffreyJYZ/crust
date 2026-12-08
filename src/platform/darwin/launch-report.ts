/**
 * The launch diagnostics both startup paths print: the app's activation and run-loop ownership
 * from `DarwinPlatform.start()`, and a new window's number, visibility, Space and fullscreen bit
 * from `createNativeWindow`. Split out of `platform.ts` and `window-create.ts` when each reached
 * the line cap, and kept together as one responsibility: a report, never lifecycle.
 */
import { shim } from "./shim-instance.ts";
import { S } from "./objc.ts";

export function reportLaunchState(app: number): void {
	try {
		console.log(`  active    ${S.b0(app ?? 0, "isActive") ? "yes" : "no"}`);
		console.log(
			`  runloop   main thread owns it: ${Number(shim().symbols.shim_on_main_runloop() ?? -1) === 1 ? "yes" : "no"}`,
		);
	} catch {
		// Diagnostics only.
	}
}

export function reportWindowState(label: string, win: number): void {
	try {
		const number = Number(shim().symbols.shim_window_number(win) ?? 0);
		const visible = Number(shim().symbols.shim_window_is_visible(win) ?? 0);
		const behavior = Number(shim().symbols.shim_window_collection_behavior(win) ?? -1);
		console.log(
			`  window    ${label} number ${number}, visible ${visible}, on active space ${Number(shim().symbols.shim_window_is_on_active_space(win) ?? -1)}, collection behavior ${behavior}, fullscreen ${(S.q0(win, "styleMask") & (1 << 14)) !== 0}`,
		);
	} catch {
		// Diagnostics only.
	}
}
