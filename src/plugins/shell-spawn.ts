/**
 * The spawn half of `crust:shell`: turn a parsed plan into a detached child, wire its bounded rings
 * and drains, and register it for group-aware reaping. Kept apart so the command registry stays
 * about commands and the process-group/environment decisions have one home.
 */

import type { PluginContext } from "./define";
import { childEnv } from "./child-env";
import { type SpawnArgs, parseSpawn } from "./shell-args";
import { type ShellFailure, shellFailure } from "./shell-failure";
import { groupAlive, markGrouped, trackGroupedChild } from "./shell-group";
import type { ShellOptions } from "./shell";
import type { ShellRules } from "./shell-resolve";
import { type Live, prune } from "./shell-state";
import { clearKillTimer } from "./shell-kill";
import {
	type Child,
	createLineRing,
	createQuiet,
	drain,
	type Emit,
	lineSink,
	OUTPUT_MAX_MS,
	OUTPUT_QUIET_MS,
} from "./shell-stream";

export type SpawnOutcome = { ok: true; id: string } | ShellFailure;

const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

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
	void Promise.all([
		drain(child.stdout, stdout, lineSink(emit, id, "stdout"), quiet),
		drain(child.stderr, stderr, lineSink(emit, id, "stderr"), quiet),
	]).then(
		() => quiet.done(),
		() => quiet.done(),
	);
	const record: Live = { id, child, stdout, stderr, quiet, stdinClosed: false };
	processes.set(id, record);
	markGrouped(child);
	trackGroupedChild(child);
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
