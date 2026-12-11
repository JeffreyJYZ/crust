/**
 * A pid's own activation state, read from `NSRunningApplication`, never from what the desktop shows.
 *
 * The frontmost app is a property of the whole machine: a human switching apps, a fullscreen Space or
 * an unrelated window server event changes it while a launch does nothing. `NSRunningApplication
 * runningApplicationWithProcessIdentifier:` answers for one pid, so a launch that activated is caught
 * even after someone clicked elsewhere, and one that did not is never confused with a busy desktop.
 *
 * An unknown answer (`undefined`) is kept apart from `false` on purpose: a process with no running
 * application is not proof of inactivity, and a check built on it must fail rather than pass empty.
 */
import { cls, S } from "./objc.ts";

/** One pid's answer: `true` active, `false` inactive, `undefined` when the pid is not an app. */
export type ActiveState = boolean | undefined;

let appKitReady = false;

/**
 * `NSRunningApplication` answers nil until AppKit has an application for this process, so the first
 * read creates the shared application. Measured 2026-12-11: the lookup returned nil for its own pid
 * before `+sharedApplication` and a proxy object after it, while startup alone never activates.
 */
function ensureAppKit(): void {
	if (appKitReady) return;
	S.p0(cls("NSApplication"), "sharedApplication", true);
	appKitReady = true;
}

/** Whether a pid's own app is active, or `undefined` off macOS or when no app carries that pid. */
export function isActivePid(pid: number): ActiveState {
	if (process.platform !== "darwin") return undefined;
	if (!Number.isInteger(pid) || pid <= 0) return undefined;
	ensureAppKit();
	const running = S.p1Or0(
		cls("NSRunningApplication"),
		"runningApplicationWithProcessIdentifier:",
		pid,
	);
	if (!running) return undefined;
	return S.b0(running, "isActive");
}

/** One observation: which pid, and what its own activation state answered. */
export interface ObservedActivation {
	pid: number;
	active: ActiveState;
}

/**
 * Why a set of observations fails, or `null` when every pid answered exactly `false`.
 *
 * `undefined` fails: "no running application" cannot prove a launch stayed inactive. `true` fails:
 * the app activated. Only a definite `false` passes, so the check cannot be satisfied by a query
 * that never answered.
 */
export function inactiveVerdict(observed: readonly ObservedActivation[]): string | null {
	const bad = observed.filter((entry) => entry.active !== false);
	if (bad.length === 0) return null;
	const named = bad.map((entry) => {
		const state = entry.active === undefined ? "unknown" : "active";
		return `${entry.pid} ${state}`;
	});
	return `launch reported active or unknown for ${named.join(", ")}`;
}
