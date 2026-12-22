/**
 * Capture-then-restore wrapper for the butter sweep child, in the shape `probe-run` uses for a
 * single command: capture the frontmost app before the probe starts, run the probe, then restore
 * that same app from a `finally` so a thrown test, a failed assertion and a timed-out run all
 * restore before the error propagates. The restore sits around the whole spawn, never inside a
 * per-row callback a failure would skip.
 *
 * The restore is verified: it reads the frontmost app back and reports the name it actually saw,
 * so a restore that never landed says so instead of claiming one. The caller kills and reaps every
 * probe process inside `run` before returning; macOS activates the next app in z-order when a
 * process leaves the table, so restoring before the pid is gone lets the system pick the winner.
 *
 * No `probe-run` wrapping is required or assumed. The sweep test passes `restore: ACTIVATE`
 * itself, and activation is off unless `CRUST_SWEEP_ACTIVATE=1`: a test run that fronts its own
 * window takes the owner's screen and holds it for the sweep's whole length, so the activating run
 * is opt-in and the wrapper's capture/restore exists for that run only. Fullscreen handling stays
 * with the real restore, which restores a fullscreen app when the probe activated. A `finally`
 * cannot survive the parent being killed; that case stays out of scope here.
 */
import { captureFrontmost, restoreFocus, restoreFocusVerified, type RestoreResult } from "./harness/focus.ts";
import { type CapturedFocus } from "./harness/guard.ts";

/** The OS calls the wrapper needs, injectable so a test can drive it with a fake and never touch the screen. */
export interface SweepFocusIo {
	capture(): Promise<CapturedFocus | undefined>;
	restore(target: CapturedFocus, activated?: boolean): Promise<void>;
	/** Optional verified restore; when absent the wrapper falls back to `restore`. */
	restoreVerified?(target: CapturedFocus, activated?: boolean): Promise<RestoreResult>;
}

/** The real IO: the harness capture and verified restore pair. The sweep's read-back gets 3 s
 *  because `open -a` answers before activation settles under a full sweep's load. */
export const sweepFocusIo: SweepFocusIo = {
	capture: () => captureFrontmost(),
	restore: (target, activated) => restoreFocus(target, { activated }),
	restoreVerified: (target, activated) =>
		restoreFocusVerified(target, { attempts: 12, activated }),
};

/** How long the sweep lets a killed probe group drain before reporting a survivor. */
export const REAP_WINDOW_MS = 3000;
const REAP_DELAY_MS = 20;

/** True only when the pid is no longer in the process table; an EPERM still means it is there. */
export function processGone(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return false;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ESRCH";
	}
}

/** One `ps` read: the pids sharing a process group. Empty when none survive. */
export function groupMembers(pgid: number): number[] {
	try {
		const rows = Bun.spawnSync(["ps", "-Ao", "pid=,pgid="]).stdout.toString();
		const pids: number[] = [];
		for (const row of rows.split("\n")) {
			const [pid, group] = row.trim().split(/\s+/);
			if (pid && Number(group) === pgid) pids.push(Number(pid));
		}
		return pids;
	} catch {
		return [];
	}
}

/** `pgid` for a live pid, or undefined when it is already gone. */
export function processGroupOf(pid: number): number | undefined {
	try {
		const out = Bun.spawnSync(["ps", "-o", "pgid=", "-p", String(pid)]);
		const value = out.stdout.toString().trim();
		return value ? Number(value) : undefined;
	} catch {
		return undefined;
	}
}

/** `pid, ppid, command` for a survivor, so a failed drain names what is still alive and why. */
export function describePid(pid: number): string {
	try {
		const out = Bun.spawnSync(["ps", "-o", "pid=,ppid=,command=", "-p", String(pid)]);
		return out.stdout.toString().trim();
	} catch {
		return `${pid} (ps failed)`;
	}
}

export interface ReapResult {
	/** True only when no member of the group is left in the process table. */
	gone: boolean;
	/** Members still alive at the moment of the kill. */
	before: number[];
	/** Members still alive after the bounded wait; empty when the group drained. */
	remaining: number[];
}

/**
 * Kill a detached probe's whole process group and wait, bounded, until it drains. The child is
 * spawned detached, so its pid is the group id and every shell, sidecar or helper it started is in
 * the group. Only once no member is left may the restore run: an activated app's exit hands the
 * front to the next app in z-order, and a survivor from the probe does the same.
 */
export async function killAndReapGroup(
	pgid: number,
	options: {
		attempts?: number;
		delayMs?: number;
		sleep?: (ms: number) => Promise<void>;
		members?: (pgid: number) => number[];
		kill?: (pgid: number) => void;
	} = {},
): Promise<ReapResult> {
	const members = options.members ?? groupMembers;
	const before = members(pgid);
	if (before.length > 0) {
		try {
			const kill = options.kill ?? ((group: number) => process.kill(-group, "SIGKILL"));
			kill(pgid);
		} catch {
			// Already gone between the read and the kill; the bounded wait below is the proof.
		}
	}
	const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
	const delayMs = options.delayMs ?? REAP_DELAY_MS;
	const attempts = options.attempts ?? Math.ceil(REAP_WINDOW_MS / delayMs);
	let remaining = members(pgid);
	for (let attempt = 0; attempt < attempts && remaining.length > 0; attempt++) {
		await sleep(delayMs);
		remaining = members(pgid);
	}
	return { gone: remaining.length === 0, before, remaining };
}

export interface SweepFocusOptions {
	restore?: boolean;
	/** Whether the probe took focus by activating; a fullscreen capture is restored only then. */
	activated?: boolean;
	io?: SweepFocusIo;
	fallback?: string;
	/** Receives what the verified restore saw, so a caller can report it instead of asserting prose. */
	onRestored?: (result: RestoreResult | undefined) => void;
	/** Receives the capture, `undefined` when it failed. A caller asserts the restore landed only
	 *  when something was captured: the fallback is a courtesy, not a promise about the owner's app. */
	onCaptured?: (captured: CapturedFocus | undefined) => void;
}

/**
 * Run `run` with focus restored afterwards. Capture happens before `run` is called, so before any
 * activation and before the first launch inside `run`. With `restore: false` nothing is captured
 * or restored, which is the non-activating default path. A capture that fails or throws resolves
 * to the named fallback target rather than skipping the restore.
 */
export async function runSweepWithFocus<Value>(
	run: () => Promise<Value>,
	options: SweepFocusOptions = {},
): Promise<Value> {
	if (!(options.restore ?? true)) return run();
	const io = options.io ?? sweepFocusIo;
	let captured: CapturedFocus | undefined;
	try {
		captured = await io.capture();
	} catch {
		captured = undefined;
	}
	options.onCaptured?.(captured);
	// A failed or empty capture has no app to return to; skip the restore entirely instead of
	// opening the fallback app (Ghostty) and stealing focus. An explicit fallback opts in.
	const fallback = options.fallback;
	const target: CapturedFocus | undefined =
		captured ?? (fallback ? { name: fallback, fullscreen: false } : undefined);
	try {
		return await run();
	} finally {
		if (target === undefined) {
			// No captured app and no explicit fallback: do nothing rather than open Ghostty.
		} else {
			const activated = options.activated ?? true;
			try {
				const result = io.restoreVerified
					? await io.restoreVerified(target, activated)
					: (await io.restore(target, activated), undefined);
				options.onRestored?.(result);
			} catch {
				// Restore is a courtesy: it must never mask the run's own outcome or failure.
			}
		}
	}
}
