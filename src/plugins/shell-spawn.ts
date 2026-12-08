/**
 * The spawn half of `crust:shell`: turn a parsed plan into a detached child, wire its bounded rings
 * and drains, and register it for group-aware reaping. Kept apart so the command registry stays
 * about commands and the process-group/environment decisions have one home.
 */

import { childEnv } from "./child-env";
import type { PluginContext } from "./define";
import type { ShellOptions } from "./shell";
import { parseSpawn, type SpawnArgs } from "./shell-args";
import { type ShellFailure, shellFailure } from "./shell-failure";
import { groupAlive, markGrouped, trackGroupedChild } from "./shell-group";
import { clearKillTimer } from "./shell-kill";
import type { ShellRules } from "./shell-resolve";
import { type Live, prune } from "./shell-state";
import {
	type Child,
	createLineRing,
	createQuiet,
	drain,
	type Emit,
	keepReading,
	lineSink,
	OUTPUT_MAX_MS,
	OUTPUT_QUIET_MS,
	type ShellLine,
	type ShellTruncated,
} from "./shell-stream";

export type SpawnOutcome = { ok: true; id: string } | ShellFailure;

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The one event a sink gets when a stream outran its emit budget, so a prefix is never silent. */
function truncatedSink(
	emit: Emit | undefined,
	id: string,
	stream: ShellLine["stream"],
): ((emitted: number, dropped: number) => void) | undefined {
	if (emit === undefined) return undefined;
	return (emitted, dropped): void =>
		emit("shell-truncated", {
			id,
			stream,
			emitted,
			dropped,
		} satisfies ShellTruncated);
}

export interface SpawnDeps {
	rules: ShellRules;
	options: ShellOptions;
	processes: Map<string, Live>;
	nextId(): string;
}

export function spawnShell(
	args: SpawnArgs,
	ctx: PluginContext | undefined,
	deps: SpawnDeps,
): SpawnOutcome {
	const { rules, options, processes } = deps;
	const plan = parseSpawn(args, rules);
	if (!plan.ok) return plan;
	let child: Child;
	try {
		child = Bun.spawn({
			cmd: plan.cmd,
			cwd: plan.cwd,
			env: childEnv(plan.env, options.envPassthrough),
			stdin: plan.pipe ? "pipe" : "ignore",
			stdout: "pipe",
			stderr: "pipe",
			// POSIX: a group lets kill and the quit reap reach descendants too. Windows keeps
			// the ordinary child, because a Job Object is not available here.
			detached: process.platform !== "win32",
		});
	} catch (error) {
		return shellFailure(
			"spawn-failed",
			`shell.spawn: ${JSON.stringify(plan.cmd[0])} could not start: ${text(error)}`,
		);
	}
	const id = deps.nextId();
	const emit: Emit | undefined = ctx?.emit;
	const stdout = createLineRing();
	const stderr = createLineRing();
	// One idle signal for both drains: a chunk on either stream restarts the quiet window, so a
	// large buffer still arriving keeps `output()` open. EOF on both releases it now.
	const quiet = createQuiet(OUTPUT_QUIET_MS, options.drainCeilingMs ?? OUTPUT_MAX_MS);
	// The drains keep reading past a window settle, so a loaded runner that stalls the consumer
	// cannot discard rows the writer already produced; only a ceiling stops the stream.
	const drainQuiet = keepReading(quiet);
	void Promise.all([
		// `emitEvicted`, so a streaming subscriber sees the lines the ring had to drop for rather than
		// stopping at line 500, and `truncatedSink`, so outrunning the emit budget is announced.
		drain(
			child.stdout,
			stdout,
			lineSink(emit, id, "stdout"),
			drainQuiet,
			true,
			truncatedSink(emit, id, "stdout"),
		),
		drain(
			child.stderr,
			stderr,
			lineSink(emit, id, "stderr"),
			drainQuiet,
			true,
			truncatedSink(emit, id, "stderr"),
		),
	]).then(
		() => quiet.done(),
		() => quiet.done(),
	);
	const record: Live = {
		id,
		child,
		stdout,
		stderr,
		quiet,
		stdinClosed: false,
	};
	processes.set(id, record);
	markGrouped(child);
	trackGroupedChild(child);
	// Before the exit, a silent pipe is a live process thinking; after it, only a descendant can hold
	// it. Telling the quiet signal which of the two it is, is what keeps a slow writer's rows.
	void child.exited.then(
		() => quiet.exited(),
		() => quiet.exited(),
	);
	// Clearing on the direct child's exit would cancel the SIGKILL escalation while a descendant
	// still holds the group, so wait for the group instead.
	const clearWhenGone = (): void => {
		if (record.killTimer === undefined) return;
		if (!groupAlive(child)) {
			clearKillTimer(record);
			return;
		}
		setTimeout(clearWhenGone, 50);
	};
	void child.exited.then(clearWhenGone, clearWhenGone);
	prune(processes);
	return { ok: true, id };
}
