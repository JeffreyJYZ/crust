/**
 * The focus guard: capture the frontmost app once, then restore it even when the suite never reaches its own cleanup. A Ctrl-C, a `kill` or a CI timeout runs no `finally`, so `guardFocus()` installs an `exit` handler and one per signal, each of which restores synchronously, an `exit` handler cannot await, so that path is `spawnSync` of the same `open -a` the async path uses.
 * It also refuses to activate one of our own test apps: a suite that captured the previous suite's window would otherwise hand focus to a dead test app, and the next suite would capture that in turn. Refusing turns a cascade into one leak, and the fallback is said on stderr once.
 */

export const FALLBACK_APP = "Ghostty";

/** The name of the app the OS currently considers frontmost. */
export const FRONTMOST_SCRIPT =
	'tell application "System Events" to get name of first process whose frontmost is true';

export const FULLSCREEN_SCRIPT =
	'tell application "System Events" to get value of attribute "AXFullScreen" of window 1 of (first process whose frontmost is true) -- fullscreen';

/** Hard ceiling on every spawn here: a wedged System Events must never hold a gate or an exit. */
export const COMMAND_TIMEOUT_MS = 3000;

/** A command run to completion: its exit code and captured stdout. */
export interface CommandResult {
	code: number;
	stdout: string;
}

/** A blocking runner. An `exit` handler cannot await, so the guard's path reads this. */
export type SyncRunner = (command: string[], timeoutMs: number) => CommandResult;

/** A captured frontmost app: its name plus whether it was fullscreen at capture time. */
export interface CapturedFocus {
	name: string;
	fullscreen: boolean;
}

const bunSyncRunner: SyncRunner = (command, timeoutMs) => {
	try {
		const result = Bun.spawnSync(command, {
			stdin: "ignore",
			stdout: "pipe",
			stderr: "ignore",
			timeout: timeoutMs,
		});
		return { code: result.exitCode ?? 1, stdout: result.stdout.toString() };
	} catch {
		// No `open`, no osascript: the courtesy is unavailable.
		return { code: 1, stdout: "" };
	}
};

/** The events that skip a suite's own cleanup: its normal exit plus the three that kill it. */
export const GUARD_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
export type GuardSignal = (typeof GUARD_SIGNALS)[number];
export type GuardEvent = "exit" | GuardSignal;

/** Injectable process wiring, so a test can fire a handler without signalling its own runner. */
export interface GuardHooks {
	on: (event: GuardEvent, listener: () => void) => () => void;
	die: (signal: GuardSignal) => void;
}

const processHooks: GuardHooks = {
	on: (event, listener) => {
		process.on(event, listener);
		return () => void process.removeListener(event, listener);
	},
	die: (signal) => void process.kill(process.pid, signal),
};

const OWN_NAME = /crust-e2e|^crust-app$/i;
const OWN_PATH = /crust-e2e|\/T\/|\/tmp\//i;

const quote = (name: string): string => name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

const captureName = (run: SyncRunner): string | undefined => {
	const { code, stdout } = run(["osascript", "-e", FRONTMOST_SCRIPT], COMMAND_TIMEOUT_MS);
	const name = stdout.trim();
	return code === 0 && name.length > 0 ? name : undefined;
};

const parseFullscreen = (result: CommandResult): boolean => {
	const value = result.stdout.trim().toLowerCase();
	return result.code === 0 && (value === "true" || value === "1" || value === "yes");
};

const isFullscreen = (name: string, run: SyncRunner): boolean => {
	try {
		const result = run(["osascript", "-e", FULLSCREEN_SCRIPT], COMMAND_TIMEOUT_MS);
		return parseFullscreen(result);
	} catch {
		return false;
	}
};

const captureTarget = (run: SyncRunner): CapturedFocus | undefined => {
	const name = captureName(run);
	if (name === undefined) return undefined;
	return { name, fullscreen: isFullscreen(name, run) };
};

const processPath = (name: string, run: SyncRunner): string | undefined => {
	const script = `tell application "System Events" to get POSIX path of file of process "${quote(name)}"`;
	const { code, stdout } = run(["osascript", "-e", script], COMMAND_TIMEOUT_MS);
	const path = stdout.trim();
	return code === 0 && path.length > 0 ? path : undefined;
};

const windowCount = (name: string, run: SyncRunner): number | undefined => {
	const script = `tell application "System Events" to count windows of process "${quote(name)}"`;
	const { code, stdout } = run(["osascript", "-e", script], COMMAND_TIMEOUT_MS);
	const count = Number.parseInt(stdout.trim(), 10);
	return code === 0 && Number.isFinite(count) ? count : undefined;
};

const refusal = (name: string, run: SyncRunner, ignore: readonly string[]): string | undefined => {
	const lower = name.toLowerCase();
	if (ignore.some((entry) => entry.toLowerCase() === lower))
		return `${name} is on the ignore list`;
	if (OWN_NAME.test(name)) return `${name} is a crust test app`;
	const path = processPath(name, run);
	if (path !== undefined && OWN_PATH.test(path)) return `${name} runs from a scratch path`;
	if (windowCount(name, run) === 0) return `${name} has no window`;
	return undefined;
};

export interface GuardOptions {
	run: SyncRunner;
	platform: string;
	fallback?: string;
	ignore?: readonly string[];
	write?: (line: string) => void;
	hooks?: GuardHooks;
}

export function makeGuard(options: GuardOptions) {
	const fallback = options.fallback ?? FALLBACK_APP;
	const write = options.write ?? ((line: string) => void process.stderr.write(line));
	const hooks = options.hooks ?? processHooks;
	const ignore = options.ignore ?? [];

	let target: CapturedFocus | undefined;
	let armed = false;
	let restored = false;
	let noted = false;
	let disarm = (): void => {};

		const note = (reason: string): void => {
		if (noted) return;
		noted = true;
		write(`focus: ${reason}; restoring ${fallback} instead\n`);
	};

		const restoreSync = (): void => {
		if (options.platform !== "darwin" || restored) return;
		restored = true;
		if (target?.fullscreen === true) return;
		options.run(["open", "-a", target?.name ?? fallback], COMMAND_TIMEOUT_MS);
	};

	const decide = (): CapturedFocus | undefined => {
		if (options.platform !== "darwin") return undefined;
		const captured = captureTarget(options.run);
		if (captured === undefined) {
			// Could not capture a name: keep the old fallback behaviour.
			return { name: fallback, fullscreen: false };
		}
		const reason = refusal(captured.name, options.run, ignore);
		if (reason === undefined) return captured;
		note(reason);
		return { name: fallback, fullscreen: false };
	};

	const guardFocus = (): CapturedFocus | undefined => {
		if (armed) return target;
		armed = true;
		const offs = GUARD_SIGNALS.map((signal) =>
			hooks.on(signal, () => {
				restoreSync();
				disarm();
				hooks.die(signal);
			}),
		);
		offs.push(hooks.on("exit", restoreSync));
		disarm = () => {
			for (const off of offs) off();
			offs.length = 0;
		};
		target = decide();
		return target;
	};

	return { guardFocus };
}

export const guardFocus = makeGuard({
	run: bunSyncRunner,
	platform: process.platform,
	fallback: process.env.CRUST_FOCUS_FALLBACK,
	ignore: (process.env.CRUST_FOCUS_IGNORE ?? "")
		.split(",")
		.map((name) => name.trim())
		.filter((name) => name.length > 0),
}).guardFocus;
