/**
 * The native half `crust:pty` picks per platform: one interface, two implementations.
 *
 * POSIX is `Bun.Terminal` (`pty-posix.ts`). Windows is a ConPTY shim
 * (`platform/windows/pty-conpty.ts`), because `Bun.Terminal` does not exist there. The plugin owns
 * the handles, the argument readers and the events; a backend owns only the pty and its child, so
 * neither platform's spawn rules leak into the other.
 *
 * A handle is deliberately shaped like the part of `Bun.Subprocess` `child-reap` tracks (`pid`,
 * `exitCode`, `signalCode`, `exited`, `kill`), so the same reap ends a ConPTY shell and a
 * `Bun.Terminal` one with no branch in the reap.
 */

/** What `open` needs from the caller: a program, a size, and where its bytes go. */
export interface PtyOpenRequest {
	/** The host's `pty.shell`, resolved to a real path by `pty-host.ts`. */
	shell: string;
	/** Extra command line for a probe that needs a non-interactive client; the plugin passes none. */
	args?: string;
	cols: number;
	rows: number;
	cwd: string;
	env: Record<string, string>;
	/** One read's bytes, in order. The sink base64s each frame, so this is never decoded. */
	onData: (bytes: Uint8Array) => void;
}

/** Whether the native close finished, or left a handle behind for a later reclaim. */
export type PtyCleanup = "clean" | "incomplete";

/**
 * Bound per stage of a page close: one SIGTERM grace (2000 ms) plus a small reap margin. The
 * backend's close and the plugin's exit check each use it, so a close can take up to two of these
 * in series (~5 s). Either stage that cannot confirm termination answers `incomplete`.
 */
export const PTY_CLOSE_DEADLINE_MS = 2500;

/** One live terminal, as the plugin and `child-reap` see it. */
export interface PtyTerminal {
	readonly pid: number;
	readonly closed: boolean;
	/** Read after `close`: `incomplete` means the pty or child still holds a native handle. */
	readonly cleanup: PtyCleanup;
	readonly exitCode: number | null;
	readonly signalCode: string | number | null;
	/** The child's own status; never the pty's lifecycle code. */
	readonly exited: Promise<number>;
	/** How many bytes the pty accepted; a throw means the terminal is gone. */
	write(data: string): number;
	resize(cols: number, rows: number): void;
	/**
	 * Hang up the child and release the pty. A clean close is idempotent; an `incomplete` or rejected
	 * close is retryable by a later call. Resolves `clean` only once the child and its group are gone.
	 */
	close(): Promise<PtyCleanup>;
	/** Signal the child only, leaving the handle's own close to the caller. */
	kill(signal?: string | number): void;
}

/** A platform's pty. `open` throws on failure; the plugin turns that into `spawn-failed`. */
export interface PtyBackend {
	open(request: PtyOpenRequest): PtyTerminal;
}
