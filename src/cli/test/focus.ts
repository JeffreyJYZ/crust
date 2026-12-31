/**
 * Hand focus back to whatever app the human was using before a probe launched or activated a GUI app. Every crust launch activates its app, AppKit only lists windows on the active Space, so the app has to be active to be in the accessibility tree, which means a harness that stops at its verdict leaves the person staring at a test window. That window is whoever was frontmost before the probe, not a fixed terminal.
 * Capture before the probe launches (`captureFrontmost()`), then pass the saved record to `restoreFocus(saved)` afterwards. A capture that fails resolves to no restore: a missing app is not a reason to move the human's focus. Everything here is a courtesy, never an assertion: each spawn is timeboxed and every failure is swallowed, so a wedged System Events or a missing app cannot hang or fail a run.
 * `guardFocus()` (see `guard.ts`, re-exported here) is the same courtesy for the case a suite cannot write itself: a Ctrl-C, a `kill` or a CI timeout runs no `finally`, so it captures once and restores from `exit` and the three signals.
 * `restoreFocusVerified()` is for a caller that wants to know the restore landed: `open -a` returns before activation settles, so it reads the frontmost app back a bounded number of times and reports the name it actually saw instead of claiming a restore it never got.
 *
 * Fullscreen handling: a fullscreen app owns its own Space. `restoreFocus()` therefore skips a
 * fullscreen capture only when the probe never activated anything (`activated: false`); a probe
 * that did activate gets the Space switched back to the app the human was in, which is the restore
 * the human asked for. The flag is read from the frontmost app's `AXFullScreen` attribute via
 * System Events; that attribute is only meaningful for a windowed app with a window, so a process
 * with no window, a failed probe or a non-darwin platform all resolve to `false`, which is the safe
 * "restore as before" default.
 */
import {
	COMMAND_TIMEOUT_MS,
	type CapturedFocus,
	type CommandResult,
	FRONTMOST_SCRIPT,
	FULLSCREEN_SCRIPT as GUARD_FULLSCREEN_SCRIPT,
} from "@/cli/test/guard.ts";

/** How many times a verified restore reads the frontmost app back before giving up. */
export const VERIFY_ATTEMPTS = 12;

/** The gap between those reads: twelve over ~3 s is longer than activation takes under load. */
export const VERIFY_DELAY_MS = 250;

/** AppleScript that reads the frontmost app's fullscreen state. The trailing comment keeps the
 *  lowercase word "fullscreen" in the script text so a probe can match it by substring. */
export const FULLSCREEN_SCRIPT =
	'tell application "System Events" to get value of attribute "AXFullScreen" of window 1 of (first process whose frontmost is true) -- fullscreen';

/** A captured frontmost app: its name plus whether it was fullscreen at capture time. */
export type Frontmost = CapturedFocus;

/** A restore that was checked, not just attempted. */
export interface RestoreResult {
	/** True only when reading the frontmost app back matched the app that was captured. */
	restored: boolean;
	/** The last name read back, so a miss says which app is in front rather than nothing. */
	actual?: string;
}

/** Whether the probe this restore follows took focus by activating. */
export interface RestoreOptions {
	/** `true` restores even a fullscreen capture; a probe that never activated leaves the Space. */
	activated?: boolean;
}

/** Injection points, so a unit test of the polling never waits and never touches the screen. */
export interface VerifyOptions extends RestoreOptions {
	attempts?: number;
	delayMs?: number;
	/** Injected sleep; defaults to `Bun.sleep`. */
	sleep?: (ms: number) => Promise<void>;
}

export type { CapturedFocus, CommandResult } from "@/cli/test/guard.ts";
export {
	type GuardEvent,
	type GuardHooks,
	type GuardOptions,
	type GuardSignal,
	GUARD_SIGNALS,
	guardFocus,
	makeGuard,
	type SyncRunner,
} from "@/cli/test/guard.ts";

/**
 * Injectable command runner. Defaults to a timeboxed `Bun.spawn`; tests pass their own so they
 * never touch the real frontmost app. The runner must resolve (never hang) within its timeout.
 */
export type Runner = (command: string[], timeoutMs: number) => Promise<CommandResult>;

/** The real runner: spawn, read stdout to the end, and SIGKILL on the deadline. */
const bunRunner: Runner = async (command, timeoutMs) => {
	const child = Bun.spawn(command, { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
	try {
		const [code, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
		return { code, stdout };
	} finally {
		clearTimeout(timer);
	}
};

/**
 * Build the focus operations around an injectable runner and platform. `platform` is a parameter so
 * the non-darwin early return can be tested; production passes `process.platform`.
 */
export function makeFocus(runner: Runner, platform: string) {
	/** Parse an AXFullScreen answer into a boolean. A failed or blank probe means "not fullscreen". */
	const parseFullscreen = (result: CommandResult): boolean => {
		const value = result.stdout.trim().toLowerCase();
		return result.code === 0 && (value === "true" || value === "1" || value === "yes");
	};

	/** The frontmost app and its fullscreen flag, or undefined on non-darwin, a failed/blank osascript, or a throw. */
	const captureFrontmost = async (): Promise<Frontmost | undefined> => {
		if (platform !== "darwin") return undefined;
		try {
			const { code, stdout } = await runner(
				["osascript", "-e", FRONTMOST_SCRIPT],
				COMMAND_TIMEOUT_MS,
			);
			const name = stdout.trim();
			if (code !== 0 || name.length === 0) return undefined;
			let fullscreen = false;
			try {
				const fsResult = await runner(
					["osascript", "-e", GUARD_FULLSCREEN_SCRIPT],
					COMMAND_TIMEOUT_MS,
				);
				fullscreen = parseFullscreen(fsResult);
			} catch {
				// No window, no AX attribute, or a wedged System Events: treat as not fullscreen.
				fullscreen = false;
			}
			return { name, fullscreen };
		} catch {
			// No osascript, no window server, or a wedged System Events: no saved target.
			return undefined;
		}
	};

	/** Resolve a captured value or a bare name into its name. */
	const resolveName = (target?: string | Frontmost): string | undefined =>
		typeof target === "string" ? target : target?.name;

	/** Resolve the fullscreen flag carried by a captured value. A bare name carries none. */
	const resolveFullscreen = (target?: string | Frontmost): boolean =>
		typeof target === "string" ? false : (target?.fullscreen ?? false);

	/** Activate the saved app. A courtesy: never throws. No app is activated when nothing was
	 *  captured: a failed capture is not a reason to move the human's focus to a fixed terminal.
	 *  A fullscreen capture is restored only when the probe activated; otherwise the Space stays
	 *  where it is. A caller that wants the old Ghostty fallback constructs it itself. */
	const restoreFocus = async (
		target?: string | Frontmost,
		options: RestoreOptions = {},
	): Promise<void> => {
		if (platform !== "darwin") return;
		if (resolveFullscreen(target) && options.activated !== true) return;
		const name = resolveName(target);
		if (!name) return;
		try {
			await runner(["open", "-a", name], COMMAND_TIMEOUT_MS);
		} catch {
			// No `open`, no window server: the courtesy is unavailable.
		}
	};

	/**
	 * Activate the saved app and read it back until it is actually frontmost. A failed read is not a
	 * failed restore, `open -a` answers before the app comes forward, so this polls a bounded
	 * number of times, then reports the name it saw last. Off macOS there is nothing to verify.
	 * A fullscreen capture is skipped, not polled, when the probe never activated.
	 */
	const restoreFocusVerified = async (
		target?: string | Frontmost,
		options: VerifyOptions = {},
	): Promise<RestoreResult> => {
		const activated = options.activated ?? true;
		if (resolveFullscreen(target) && !activated) return { restored: false };
		const name = resolveName(target);
		if (!name) return { restored: false };
		const want = name.trim().toLowerCase();
		await restoreFocus(target, { activated });
		if (platform !== "darwin") return { restored: true };
		const attempts = options.attempts ?? VERIFY_ATTEMPTS;
		const delayMs = options.delayMs ?? VERIFY_DELAY_MS;
		const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
		let actual: string | undefined;
		for (let attempt = 1; attempt <= attempts; attempt++) {
			const captured = await captureFrontmost();
			actual = captured?.name;
			if (actual?.trim().toLowerCase() === want) return { restored: true, actual };
			// `open -a` answers before activation settles, so a single call can miss under
			// load; reinforce it on every failed read before waiting for the next one.
			if (attempt < attempts) {
				await restoreFocus(target, { activated });
				await sleep(delayMs);
			}
		}
		return { restored: false, actual };
	};

	return { captureFrontmost, restoreFocus, restoreFocusVerified };
}

export const { captureFrontmost, restoreFocus, restoreFocusVerified } = makeFocus(
	bunRunner,
	process.platform,
);
