/**
 * Process-level helpers for `crust:sidecar`: how a child is spawned and the bounded grace before a
 * stubborn child is killed. Kept apart from the command registry so neither file passes the 200-line cap.
 */

/** SIGTERM first; a child that ignores it gets SIGKILL after this long. Injectable in tests. */
export const KILL_GRACE_MS = 2000;

/** Readers get a short quiet window after exit and a hard ceiling even if a descendant keeps writing. */
export const SIDECAR_DRAIN_QUIET_MS = 100;
export const SIDECAR_DRAIN_CEILING_MS = 1000;

export const encoder = new TextEncoder();

/** `Bun.spawn` opens all three pipes; stdin must be a pipe for `sidecar.write` to drive a daemon. */
export const bunSpawn: import("./sidecar-types").SidecarSpawner = (cmd, options) =>
	Bun.spawn([...cmd], {
		cwd: options.cwd,
		env: options.env,
		stdin: "pipe",
		stdout: "pipe",
		stderr: "pipe",
		// POSIX only; Windows would need a Job Object to reach a daemon's descendants.
		detached: options.detached ?? process.platform !== "win32",
	}) as unknown as import("./sidecar-types").SidecarChild;
