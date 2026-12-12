/**
 * The end of every `crust test` run, whatever path got here: tear the children
 * down in `teardown.ts`'s order (kill, reap, restore), fail the run by name
 * if a pid survives, settle the evidence pumps, copy the app log in, and
 * write the manifest last. A throw from teardown itself is returned, not
 * raised, so the manifest still lands before the caller rethrows it.
 */

import type { LoadedConfig } from "@/config";
import { logDirs } from "@/logging/paths.ts";
import type { EvidenceRun } from "./evidence.ts";
import type { Frontmost, RestoreResult } from "./focus.ts";
import type { ChildHandle } from "./spawn.ts";
import { alivePid, signalGroup, teardownRun, type TeardownIO } from "./teardown.ts";
import type { TestSupervisorDeps } from "./deps.ts";

/** Everything the finish phase needs from the run so far. */
export interface FinishArgs {
	deps: TestSupervisorDeps;
	evidence: EvidenceRun | undefined;
	captured: Frontmost | undefined;
	launched: boolean;
	frontend: ChildHandle | undefined;
	runtime: ChildHandle | undefined;
	testChild: ChildHandle | undefined;
	pumps: Array<Promise<void>>;
	config: LoadedConfig["config"] | undefined;
	policies: { activation: string; space: string };
	startedAt: Date;
	testFileRel: string;
	timedOut: boolean;
	/** The signal that stopped the run, when one did. */
	interruptedBy?: string;
	failure: string | undefined;
	exitCode: number;
}

/** The verdict after teardown: survivors may have turned a pass into a failure. */
export interface FinishResult {
	exitCode: number;
	failure: string | undefined;
	thrown: unknown;
}

/** Kill, reap, restore, then evidence. See the file header. */
export async function finishTestRun(args: FinishArgs): Promise<FinishResult> {
	const { deps } = args;
	let { exitCode, failure } = args;
	let thrown: unknown;
	let focusResult: RestoreResult | undefined;
	let focusSkipped: string | undefined;
	let survivors: number[] = [];
	const targets = [args.testChild, args.runtime, args.frontend]
		.filter((child): child is ChildHandle => child !== undefined)
		.map((child) => ({ pid: child.pid, exited: child.exited }));
	const partialIO = deps.teardownIO ?? {};
	const io: TeardownIO = {
		signalGroup: partialIO.signalGroup ?? ((pid, signal) => signalGroup(pid, signal)),
		isAlive: partialIO.isAlive ?? ((pid) => alivePid(pid)),
		sleep: partialIO.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms))),
		graceMs: partialIO.graceMs,
		settleMs: partialIO.settleMs,
		pollMs: partialIO.pollMs,
		restore:
			partialIO.restore ??
			(async () => {
				if (args.captured === undefined) return;
				if (!args.launched) {
					// Nothing was spawned, so no window existed to take focus. Restoring here would
					// move the human's screen to fix a focus change that never happened.
					focusResult = { restored: true };
					focusSkipped = "no child launched";
					return;
				}
				// Only `always` activates at launch; every other effective policy is `never`, so the
				// run took no focus and `open -a` here would steal the screen for nothing.
				if (args.policies.activation !== "always") {
					focusResult = { restored: true };
					focusSkipped = `activation ${args.policies.activation} does not take focus`;
					return;
				}
				focusResult = await deps.restoreFocusVerified(args.captured, { activated: true });
				if (!focusResult.restored) {
					deps.writeErr(
						`  focus     could not restore ${args.captured.name}${focusResult.actual ? ` (frontmost is ${focusResult.actual})` : ""}\n`,
					);
				}
			}),
	};
	try {
		survivors = await teardownRun(targets, io);
	} catch (caught) {
		// A crashed teardown is a failed run, and the manifest must say so: without this the run
		// reads clean while a kill or a reap never happened.
		thrown = caught;
		survivors = [];
		exitCode = 1;
		const reason = caught instanceof Error ? caught.message : String(caught);
		failure =
			failure === undefined
				? `teardown failed: ${reason}`
				: `${failure}; teardown failed: ${reason}`;
		deps.writeErr(`crust test: ${failure}\n`);
	}
	if (survivors.length > 0) {
		exitCode = 1;
		failure ??= `survivor process ${survivors.join(", ")} still alive after teardown`;
		deps.writeErr(`crust test: ${failure}\n`);
	}
	const evidence = args.evidence;
	if (evidence !== undefined) {
		const settle = deps.deadline(2000);
		await Promise.race([Promise.allSettled(args.pumps), settle.wait]);
		settle.cancel();
		if (args.config !== undefined && args.runtime !== undefined) {
			await evidence.copy(
				"appLog",
				logDirs({ appId: args.config.app.id, dir: args.config.logging?.dir }).file,
			);
		}
		const pids: Record<string, number> = { supervisor: deps.pid() };
		if (args.frontend !== undefined) pids.frontend = args.frontend.pid;
		if (args.runtime !== undefined) pids.runtime = args.runtime.pid;
		if (args.testChild !== undefined) pids.test = args.testChild.pid;
		await evidence.writeManifest({
			command: "test",
			startedAt: args.startedAt.toISOString(),
			endedAt: deps.now().toISOString(),
			exitCode,
			activation: args.policies.activation,
			space: args.policies.space,
			testFile: args.testFileRel,
			pids,
			...(args.timedOut ? { timedOut: true } : {}),
			...(args.interruptedBy === undefined ? {} : { signal: args.interruptedBy }),
			...(survivors.length > 0 ? { survivors } : {}),
			...(focusResult === undefined
				? {}
				: {
						focus:
							focusSkipped === undefined
								? focusResult
								: { ...focusResult, skipped: focusSkipped },
					}),
			...(failure === undefined ? {} : { error: failure }),
		});
		await evidence.done();
		if (exitCode !== 0) deps.writeErr(`  evidence  ${evidence.dir}\n`);
	}
	return { exitCode, failure, thrown };
}
