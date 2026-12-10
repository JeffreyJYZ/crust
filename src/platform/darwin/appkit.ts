/**
 * Bringing NSApplication up, in the measured order: compile the shim, preflight every selector, then `NSApplicationLoad` → `sharedApplication` → policy. The caller owns the pump and the run-loop mode, so `startAppKit` returns the app object alone.
 *
 * `finishAppKit` is the rest of the launch, `finishLaunching` plus the default bar, kept separate because it can wait: a window created before both composites exactly like one created after (measured 2026-12-08, window-server pixels), while an empty bar on a visible window is visible. So the runtime issues the first navigation first and finishes here before the window is ordered front.
 */
import { bootMark } from "@/boot-marks-lazy.ts";
import { shim } from "./shim-instance.ts";
import { liveMainMenu, recordDefaultBar } from "./menu-default.ts";
import { cls, cstr, S } from "./objc.ts";
import { PREFLIGHT, preflightError } from "./preflight.ts";

export function startAppKit(appName: string): number {
	bootMark("appKitPreflightStart");
	const failures: string[] = [];
	for (const entry of PREFLIGHT) {
		const error = preflightError(entry);
		if (error) failures.push(error);
	}
	if (failures.length > 0) {
		throw new Error(`${appName}: selector preflight failed:\n  ${failures.join("\n  ")}`);
	}
	bootMark("appKitPreflightDone");

	const loaded = Number(shim().symbols.shim_app_load() ?? 0);
	if (!loaded) throw new Error("NSApplicationLoad returned false");
	bootMark("nsAppLoadReturned");

	const app = S.p0(cls("NSApplication"), "sharedApplication", true);
	if (!app) throw new Error("+[NSApplication sharedApplication] returned null");
	// Regular policy, and that alone does not bring the process forward: measured 2026-12-08,
	// `-[NSApplication isActive]` stayed false after NSApplicationLoad, sharedApplication, this
	// call and finishLaunching. The activate selector is the only thief, and activation.ts
	// refuses it under a test run.
	S.vq1(app, "setActivationPolicy:", 0);
	bootMark("appKitStarted");
	return app;
}

/** Once per process: NSApplication is a singleton, so a second platform shares this launch. */
let finished = false;

/**
 * `finishLaunching` and the default menu install, at most once. Without the first, the process
 * sits half-launched, macOS never considers it properly running, and WebKit drops the window
 * layer a few seconds in while the page keeps executing. ⌘Q, ⌘C and ⌘V are carried by
 * main-menu items, so an app with no bar has none of them; a refusal costs the shortcuts, not
 * the app, so it is reported and never thrown, and `shim_menu_ready` is the readback a test asserts.
 */
export function finishAppKit(appName: string, app: number): void {
	if (finished || !app) return;
	finished = true;
	try {
		S.v0(app, "finishLaunching");
	} catch {
		// Older systems may refuse before the run loop starts; nothing else depends on it.
	}
	const installed = Number(shim().symbols.shim_menu_install(cstr(appName)) ?? 0);
	if (!installed) console.warn(`${appName}: no main menu, ⌘Q, ⌘C and ⌘V will not work`);
	// Identity is recorded here, not inside the shim: a prebuilt library can be older than this
	// code, and then no install-time mark exists to read. `menu.isDefault` marks the unit against
	// this pointer on first use, so startup still loads no menu unit.
	else recordDefaultBar(liveMainMenu(app));
}
