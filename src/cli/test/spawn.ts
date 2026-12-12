/**
 * The three children a `crust test` run starts, and the tee that puts their
 * streams on the terminal and in the evidence directory at once. The runtime
 * goes through `spawnRuntime`, the helper `crust dev` already uses, with its
 * stdio piped instead of inherited so the runtime's stderr can land in
 * evidence; the frontend reuses `dev`'s `sh -c <beforeDevCommand>` shape in
 * its own process group; the test child runs the generated runner entry
 * (`runner-entry.ts`) under Bun in its own group, so teardown signals the
 * whole group it started.
 */

import { spawnRuntime, type RuntimeOptions } from "../dev/spawn.ts";
import { interpreter } from "../dev/interpreter.ts";
import { pumpText } from "../perf/command.ts";

/** The least of a spawned child the supervisor needs. */
export interface ChildHandle {
	readonly pid: number;
	readonly exited: Promise<number>;
	readonly stdout: ReadableStream<Uint8Array> | null;
	readonly stderr: ReadableStream<Uint8Array> | null;
	kill(signal?: NodeJS.Signals): void;
}

/** Adapt a Bun subprocess to `ChildHandle`. */
function wrap(child: {
	pid: number;
	exited: Promise<number>;
	stdout: unknown;
	stderr: unknown;
	kill: (signal?: number | NodeJS.Signals) => void;
}): ChildHandle {
	return {
		pid: child.pid,
		exited: child.exited,
		stdout: (child.stdout as ReadableStream<Uint8Array> | null) ?? null,
		stderr: (child.stderr as ReadableStream<Uint8Array> | null) ?? null,
		kill: (signal) => child.kill(signal),
	};
}

/** The runtime child, via the dev spawn helper, stderr (and stdout) piped for evidence, in its own process group so teardown's `kill(-pid)` reaches what it spawned. */
export async function spawnRuntimeProcess(options: RuntimeOptions): Promise<ChildHandle> {
	const child = await spawnRuntime({
		...options,
		detached: true,
		stdio: ["inherit", "pipe", "pipe"],
	});
	return wrap(child);
}

/** The frontend dev server, `dev`'s shape: `sh -c` in the project, its own process group. Documented gap (Windows): there is no `sh`, so `beforeDevCommand` needs a Windows shell there and this path is untested. */
export function spawnFrontendProcess(options: {
	beforeDevCommand: string;
	cwd: string;
	env: Record<string, string | undefined>;
}): ChildHandle {
	const child = Bun.spawn({
		cmd: ["sh", "-c", options.beforeDevCommand],
		cwd: options.cwd,
		stdin: "inherit",
		stdout: "pipe",
		stderr: "pipe",
		detached: true,
		env: options.env,
	});
	return wrap(child);
}

/** The test child: Bun running the generated runner entry, its own process group. */
export function spawnTestChildProcess(options: {
	runnerPath: string;
	cwd: string;
	env: Record<string, string | undefined>;
}): ChildHandle {
	const run = interpreter();
	const child = Bun.spawn({
		cmd: [...run.command, options.runnerPath],
		cwd: options.cwd,
		stdin: "inherit",
		stdout: "pipe",
		stderr: "pipe",
		detached: true,
		env: { ...run.env, ...options.env },
	});
	return wrap(child);
}

/**
 * Tee one piped stream to a terminal sink and an evidence sink. A null stream
 * (an inherited stdio) has nothing to tee and resolves at once. Pump failures
 * are swallowed: evidence is diagnostic, and a broken pipe must never turn a
 * verdict into a hang.
 */
export function teeStream(
	stream: ReadableStream<Uint8Array> | null,
	terminal: (text: string) => void,
	evidence: (text: string) => Promise<void>,
): Promise<void> {
	if (stream === null) return Promise.resolve();
	return pumpText(stream, (text) => {
		terminal(text);
		void evidence(text).catch(() => undefined);
	}).catch(() => undefined);
}
