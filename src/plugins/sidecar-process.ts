/**
 * Process-level helpers for `crust:sidecar`: how a child is spawned and the bounded grace before a
 * stubborn child is killed. Kept apart from the command registry so neither file passes the 200-line cap.
 */

import { OUTPUT_MAX_MS, OUTPUT_QUIET_MS } from "./shell-quiet";

/** SIGTERM first; a child that ignores it gets SIGKILL after this long. Injectable in tests. */
export const KILL_GRACE_MS = 2000;

/**
 * The sidecar drains share the shell's quiet window, not a second copy of it. A separate 100 ms
 * value was the whole defect: the fix that stopped truncating a slow writer landed on the shell's
 * window while the sidecar kept its own, so a 150 ms flush still kept 1 of 8 rows there.
 */
export const SIDECAR_DRAIN_QUIET_MS = OUTPUT_QUIET_MS;

/**
 * No default ceiling, for the same reason the shell has none: a fixed bound cuts a live writer whose
 * total runtime exceeds it, which is the honest batched-emitter case rather than a stuck process.
 */
export const SIDECAR_DRAIN_CEILING_MS: number | undefined = OUTPUT_MAX_MS;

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
