/**
 * `crust:shell` — the page-facing process API: spawn an allowlisted program, feed its stdin, read its bounded output, kill it, list what is live.
 * No shell is ever invoked, so a page's argument reaches the program as argv and never as a command line, and a program not named in `allow` is refused before any process exists.
 * The allow list is a set of real paths, not names, and a page-supplied `env` is refused unless the host opts in — either one alone would make the list decorative.
 */

import { installReapOnExit, trackChild } from "../child-reap.ts";
import { childEnv } from "./child-env";
import { definePlugin, type PluginContext, type PluginDefinition } from "./define";
import { type SpawnArgs, parseSpawn, requireId, unknownProcess } from "./shell-args";
import { type ShellFailure, shellFailure } from "./shell-failure";
import { clearKillTimer, terminate } from "./shell-kill";
import { type ShellRuleOptions, shellRules } from "./shell-resolve";
import { type Live, prune } from "./shell-state";
import { type WriteArgs, noStdin, readWrite } from "./shell-stdin";
import {
	type Child,
	createLineRing,
	createQuiet,
	drain,
	type Emit,
	finished,
	lineSink,
	signalName,
} from "./shell-stream";

export { createLineRing, SHELL_OUTPUT_LINES } from "./shell-stream";

/** A thrown value as the one line a refusal message can carry. */
function text(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export type SpawnOutcome = { ok: true; id: string } | ShellFailure;
export type WriteOutcome = { ok: true; bytes: number } | ShellFailure;
export type CloseOutcome = { ok: true; closed: boolean; id: string } | ShellFailure;
export type KillOutcome = { ok: true; killed: boolean; id: string } | ShellFailure;
export type ListOutcome = { ok: true; ids: string[] };
export type OutputOutcome =
	| { ok: true; stdout: string; stderr: string; exitCode: number | null; signal: string | null }
	| ShellFailure;

export type ShellCommands = {
	spawn: (args: SpawnArgs) => Promise<SpawnOutcome>;
	output: (args: { id: string }) => Promise<OutputOutcome>;
	write: (args: WriteArgs) => Promise<WriteOutcome>;
	close: (args: { id: string }) => Promise<CloseOutcome>;
	kill: (args: { id: string }) => Promise<KillOutcome>;
	list: () => ListOutcome;
};

/**
 * The host's rules: what a page may run, where, and whether it may configure the environment.
 * One definition, in `shell-resolve.ts`, because that is what reads them.
 */
export type ShellOptions = ShellRuleOptions;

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
			spawn: async (args: SpawnArgs, ctx?: PluginContext): Promise<SpawnOutcome> => {
				const plan = parseSpawn(args, rules);
				if (!plan.ok) return plan;
				let child: Child;
				try {
					child = Bun.spawn({
						cmd: plan.cmd,
						cwd: plan.cwd,
						env: childEnv(plan.env),
						stdin: plan.pipe ? "pipe" : "ignore",
						stdout: "pipe",
						stderr: "pipe",
					});
				} catch (error) {
					return shellFailure(
						"spawn-failed",
						`shell.spawn: ${JSON.stringify(plan.cmd[0])} could not start: ${text(error)}`,
					);
				}
				const id = `shell-${++next}`;
				const emit: Emit | undefined = ctx?.emit;
				const stdout = createLineRing();
				const stderr = createLineRing();
				// One idle signal for both drains: a chunk on either stream restarts the quiet window,
				// so a large buffer still arriving keeps `output()` open. EOF on both releases it now.
				const quiet = createQuiet();
				void Promise.all([
					drain(child.stdout, stdout, lineSink(emit, id, "stdout"), quiet),
					drain(child.stderr, stderr, lineSink(emit, id, "stderr"), quiet),
				]).then(
					() => quiet.done(),
					() => quiet.done(),
				);
				const record: Live = { id, child, stdout, stderr, quiet, stdinClosed: false };
				processes.set(id, record);
				trackChild(child);
				void child.exited.then(
					() => clearKillTimer(record),
					() => clearKillTimer(record),
				);
				prune(processes);
				return { ok: true, id };
			},
			output: async (args: { id: string }): Promise<OutputOutcome> => {
				const asked = requireId(args, "output");
				if (!asked.ok) return asked;
				const record = processes.get(asked.id);
				if (record === undefined) return unknownProcess("output", asked.id);
				// A descendant may keep the pipe open after exit. Wait for the readers to go quiet,
				// never a fixed deadline from the exit, so bytes already in flight are not dropped.
				if (finished(record.child)) await record.quiet.wait();
				return {
					ok: true,
					stdout: record.stdout.lines().join("\n"),
					stderr: record.stderr.lines().join("\n"),
					exitCode: record.child.exitCode,
					signal: signalName(record.child.signalCode),
				};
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
				if (finished(record.child)) return { ok: true, killed: false, id };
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
