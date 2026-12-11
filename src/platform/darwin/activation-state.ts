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
 *
 * The lookup registers lazily, so it answers `undefined` for a child that started a moment ago. That
 * is a snapshot of a launch that has not registered yet, not a verdict, so `settleActivePid` waits
 * (bounded) for the answer to appear before anything judges it.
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

/** How long a pid may stay unregistered before its silence is judged, and how often to re-ask. */
export const ACTIVATION_SETTLE_DEADLINE_MS = 2_000;
export const ACTIVATION_SETTLE_INTERVAL_MS = 20;

/** One observation: which pid, what its own activation state answered, and how it settled. */
export interface ObservedActivation {
	pid: number;
	active: ActiveState;
	/** Set when the pid never answered before the deadline. */
	timedOut?: boolean;
	/** How long the answer took to settle, in milliseconds. */
	waitedMs?: number;
}

/** The reader and clock a settle uses; the defaults are the real lookup and the published bounds. */
export interface SettleOptions {
	read?: (pid: number) => ActiveState;
	deadlineMs?: number;
	intervalMs?: number;
}

/**
 * Poll `isActivePid` until it names an app or the deadline passes, then return the settled answer.
 *
 * A child that just started has no `NSRunningApplication` yet, so one read says `undefined` and a
 * verdict built on it fails a launch that simply had not registered. Waiting bounded turns that
 * snapshot into an answer: `timedOut` is reported rather than folded into `undefined`, so a genuinely
 * unregistered pid fails with its own timeout message instead of pretending to be inactive.
 */
export async function settleActivePid(
	pid: number,
	options: SettleOptions = {},
): Promise<ObservedActivation> {
	const read = options.read ?? isActivePid;
	const deadlineMs = options.deadlineMs ?? ACTIVATION_SETTLE_DEADLINE_MS;
	const intervalMs = options.intervalMs ?? ACTIVATION_SETTLE_INTERVAL_MS;
	const startedAt = Date.now();
	let active = read(pid);
	while (active === undefined) {
		const waitedMs = Date.now() - startedAt;
		if (waitedMs >= deadlineMs) return { pid, active, timedOut: true, waitedMs };
		await new Promise((resolve) => setTimeout(resolve, intervalMs));
		active = read(pid);
	}
	return { pid, active, timedOut: false, waitedMs: Date.now() - startedAt };
}

/**
 * Why a set of observations fails, or `null` when every pid settled on exactly `false`.
 *
 * `undefined` fails: "no running application" cannot prove a launch stayed inactive, and when it
 * outlived the settle deadline the message names that timeout. `true` fails: the app activated.
 * Only a definite `false` passes, so the check cannot be satisfied by a query that never answered.
 */
export function inactiveVerdict(observed: readonly ObservedActivation[]): string | null {
	const bad = observed.filter((entry) => entry.active !== false);
	if (bad.length === 0) return null;
	const named = bad.map((entry) => {
		if (entry.active === true) return `${entry.pid} active`;
		if (entry.timedOut) return `${entry.pid} unknown after ${entry.waitedMs ?? 0}ms timeout`;
		return `${entry.pid} unknown`;
	});
	return `launch reported active or unknown for ${named.join(", ")}`;
}
