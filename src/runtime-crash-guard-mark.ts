/**
 * The launch marker: the variables a guard launch carries, the target they name, and the check
 * `startApp` and a built app's entry run before anything else. It is its own module so a normal
 * launch pays only this file: the watcher, the crash store and the start-time reader are imported
 * inside `runCrashGuardIfMarked` after the marker answers true, and that is the only launch that
 * needs them.
 */

/** The pid a guard launch watches. Set by the parent, read by `startApp` before anything else. */
export const GUARD_PID_VAR = "CRUST_CRASH_GUARD";
/** The app data directory a guard launch writes into; the record, the log and `last-crash.json`. */
export const GUARD_ROOT_VAR = "CRUST_CRASH_GUARD_ROOT";
/** The armed process's start time; a pid alone can be reused before the next poll. */
export const GUARD_SINCE_VAR = "CRUST_CRASH_GUARD_SINCE";
/** The parent's identity token, so a guard can tell a reused pid from a live one. */
export const GUARD_TOKEN_VAR = "CRUST_CRASH_GUARD_TOKEN";

/** What a guard launch was told to watch. */
export interface GuardTarget {
	pid: number;
	root: string;
	/** The parent's identity token; absent for a hand-run guard, which can only check the pid. */
	token?: string;
	/** Process start time captured when the token was armed, to detect pid reuse. */
	since?: string;
	/** Injectable in a test; defaults to reading the process start time. */
	identity?: (pid: number) => string | undefined;
}

function flag(argv: readonly string[], name: string): string | undefined {
	const index = argv.indexOf(name);
	if (index < 0) return undefined;
	return argv[index + 1];
}

/**
 * The pid, root and token this launch was told to watch, or null for a normal launch. The environment
 * is what a compiled app can carry, its argv belongs to the app, and argv is the fallback a
 * checkout and a hand-run guard use.
 */
export function guardTarget(
	env: Record<string, string | undefined> = process.env,
	argv: readonly string[] = [],
): GuardTarget | null {
	const pid = Number(env[GUARD_PID_VAR] ?? flag(argv, "--pid"));
	const root = env[GUARD_ROOT_VAR] ?? flag(argv, "--root");
	if (!Number.isInteger(pid) || pid <= 0 || typeof root !== "string" || root.length === 0) {
		return null;
	}
	const token = env[GUARD_TOKEN_VAR] ?? flag(argv, "--token");
	const since = env[GUARD_SINCE_VAR] ?? flag(argv, "--since");
	return {
		pid,
		root,
		...(token === undefined ? {} : { token }),
		...(since === undefined ? {} : { since }),
	};
}

/**
 * Run the guard in this process when this launch IS the guard; false for a normal launch. A compiled
 * app's entry calls `startApp`, so this is the one place that can tell the two apart, and it must run
 * before the single-instance lock: a guard is not a second copy of the app.
 */
export async function runCrashGuardIfMarked(
	env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
	const target = guardTarget(env);
	if (target === null) return false;
	const { watchCrashTarget } = await import("./runtime-crash-guard-watch.ts");
	await watchCrashTarget(target);
	return true;
}
