/**
 * `crust:shell` — the page-facing process API: spawn an allowlisted program, feed its stdin, read its bounded output, kill it, list what is live.
 * No shell is ever invoked, so a page's argument reaches the program as argv and never as a command line, and a program not named in `allow` is refused before any process exists.
 * The allow list is a set of real paths, not names, and a page-supplied `env` is refused unless the host opts in — either one alone would make the list decorative.
 */

import { installReapOnExit } from "../child-reap.ts";
import { definePlugin, type PluginContext, type PluginDefinition } from "./define";
import { requireId, type SpawnArgs, unknownProcess } from "./shell-args";
import { type ShellFailure, shellFailure } from "./shell-failure";
import { groupAlive } from "./shell-group";
import { terminate } from "./shell-kill";
import { exits, OUTPUT_CALL_MS, settles, timeoutMs } from "./shell-output-wait";
import { type ShellRuleOptions, shellRules } from "./shell-resolve";
import { type SpawnOutcome, spawnShell } from "./shell-spawn";
import type { Live } from "./shell-state";
import { noStdin, readWrite, type WriteArgs } from "./shell-stdin";
import { finished, signalName } from "./shell-stream";

export type { SpawnOutcome } from "./shell-spawn";
export { createLineRing, SHELL_OUTPUT_LINES } from "./shell-stream";

/** A thrown value as the one line a refusal message can carry. */
function text(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export type WriteOutcome = { ok: true; bytes: number } | ShellFailure;
export type CloseOutcome = { ok: true; closed: boolean; id: string } | ShellFailure;
export type KillOutcome = { ok: true; killed: boolean; id: string } | ShellFailure;
export type ListOutcome = { ok: true; ids: string[] };
/**
 * `timedOut` is present only when the caller's own `timeoutMs` ended the wait: the ring holds what
 * arrived, the process is still live, and `list()` still names it. A caller that passes no bound
 * gets `OUTPUT_CALL_MS`, so no call can block forever on a child stuck reading its stdin.
 */
export type OutputOutcome =
	| {
			ok: true;
			stdout: string;
			stderr: string;
			exitCode: number | null;
			signal: string | null;
			timedOut?: true;
	  }
	| ShellFailure;

export type ShellCommands = {
	spawn: (args: SpawnArgs) => Promise<SpawnOutcome>;
	output: (args: { id: string; timeoutMs?: number }) => Promise<OutputOutcome>;
	write: (args: WriteArgs) => Promise<WriteOutcome>;
	close: (args: { id: string }) => Promise<CloseOutcome>;
	kill: (args: { id: string }) => Promise<KillOutcome>;
	list: () => ListOutcome;
};

/**
 * The host's rules: what a page may run, where, and whether it may configure the environment.
 * One definition, in `shell-resolve.ts`, because that is what reads them.
 */
export type ShellOptions = ShellRuleOptions & {
	/** Optional override for the post-exit drain bound; there is no default, because a fixed one
	 * cuts a live writer whose total runtime exceeds it rather than a stuck process. */
	drainCeilingMs?: number;
	/** How long one `output` call may wait before answering what arrived with `timedOut`. */
	outputTimeoutMs?: number;
};

export function createShellPlugin(
	options: ShellOptions = {},
): PluginDefinition<"shell", ShellCommands> {
	const rules = shellRules(options);
	const processes = new Map<string, Live>();
	let next = 0;
	// A spawned program is killed only by `shell.kill`, so quitting without it left every child
	// running beside the next dev start. The reap covers the quit and the dev-restart signal.
	installReapOnExit();

	return definePlugin({
		name: "shell",
		commands: {
			spawn: async (args: SpawnArgs, ctx?: PluginContext): Promise<SpawnOutcome> =>
				spawnShell(args, ctx, {
					rules,
					options,
					processes,
					nextId: () => `shell-${++next}`,
				}),
			output: async (args: { id: string; timeoutMs?: number }): Promise<OutputOutcome> => {
				const asked = requireId(args, "output");
				if (!asked.ok) return asked;
				const record = processes.get(asked.id);
				if (record === undefined) return unknownProcess("output", asked.id);
				// A descendant may keep the pipe open after exit. Wait for the readers to go quiet,
				// never a fixed deadline from the exit, so bytes already in flight are not dropped.
				// A child that never exits (a program blocked reading its stdin) would wait forever, so
				// every call carries a bound: the caller's, else the plugin's default.
				const bound = timeoutMs(args, options.outputTimeoutMs ?? OUTPUT_CALL_MS);
				const started = Date.now();
				const left = (): number => Math.max(0, bound - (Date.now() - started));
				let timedOut = await exits(record.child, left());
				// The child exited inside the bound; its drain still needs the post-exit window.
				if (!timedOut && finished(record.child)) timedOut = await settles(record, left());
				const answer = {
					ok: true as const,
					stdout: record.stdout.lines().join("\n"),
					stderr: record.stderr.lines().join("\n"),
					exitCode: record.child.exitCode,
					signal: signalName(record.child.signalCode),
				};
				return timedOut ? { ...answer, timedOut: true as const } : answer;
			},
			write: async (args: WriteArgs): Promise<WriteOutcome> => {
				const parsed = readWrite(args);
				if (parsed === undefined) {
					return shellFailure(
						"invalid-args",
						'shell.write needs { id, data } with an id and a string "data"',
					);
				}
				const record = processes.get(parsed.id);
				if (record === undefined) return unknownProcess("write", parsed.id);
				const sink = record.child.stdin;
				if (sink === undefined || record.stdinClosed) return noStdin("write", parsed.id);
				try {
					await sink.write(parsed.data);
					await sink.flush();
				} catch (error) {
					return noStdin("write", parsed.id, text(error));
				}
				return { ok: true, bytes: Buffer.byteLength(parsed.data) };
			},
			close: async (args: { id: string }): Promise<CloseOutcome> => {
				const asked = requireId(args, "close");
				if (!asked.ok) return asked;
				const id = asked.id;
				const record = processes.get(id);
				if (record === undefined) return unknownProcess("close", id);
				const sink = record.child.stdin;
				if (sink === undefined || record.stdinClosed)
					return { ok: true, closed: false, id };
				record.stdinClosed = true;
				try {
					await sink.end();
				} catch {
					// An exited process already closed its own stdin; the page asked for that end.
				}
				return { ok: true, closed: true, id };
			},
			kill: async (args: { id: string }): Promise<KillOutcome> => {
				const asked = requireId(args, "kill");
				if (!asked.ok) return asked;
				const id = asked.id;
				const record = processes.get(id);
				if (record === undefined) return unknownProcess("kill", id);
				// A leader that exited leaves its descendants in the group (`sh -c 'daemon &'` is the
				// normal shape). Consult the group, not just the direct child, or the group is
				// unreachable through the plugin and accumulates across every dev restart.
				if (finished(record.child) && !groupAlive(record.child))
					return { ok: true, killed: false, id };
				terminate(processes, record);
				return { ok: true, killed: true, id };
			},
			list: (): ListOutcome => ({
				ok: true,
				ids: [...processes.values()]
					.filter((record) => !finished(record.child))
					.map((record) => record.id),
			}),
		},
	});
}
