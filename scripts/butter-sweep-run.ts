/**
 * Spawn and reap one butter-sweep child, in one place so both flag modes share the ordering the
 * owner requires: kill the probe's detached process group, wait bounded until every member is gone,
 * then let the caller restore. The child runs in its own group because an activated app's exit hands
 * the front to the next app in z-order; the leader alone is not the whole probe.
 */
import {
	describePid,
	groupMembers,
	killAndReapGroup,
	processGone,
	processGroupOf,
	type ReapResult,
} from "./butter-sweep-focus.ts";
import { childScript } from "./butter-sweep-helpers.ts";

const REPO = new URL("..", import.meta.url).pathname;

export interface ProbeRun {
	out: string;
	err: string;
	exitCode: number;
	pid: number;
	/** Group members still alive at the moment before the kill, printed before the restore. */
	alive: number[];
	reap: ReapResult;
}

export async function runSweepProbe(options: {
	casesPath: string;
	dir: string;
	env?: Record<string, string | undefined>;
}): Promise<ProbeRun> {
	const child = Bun.spawn(["bun", "-e", childScript(options.casesPath)], {
		cwd: REPO,
		stdout: "pipe",
		stderr: "pipe",
		// Own process group: the kill reaches every shell, sidecar and helper it started.
		detached: true,
		env: {
			...process.env,
			CRUST_TEST_CHILD: "1",
			CRUST_DATA_DIR: options.dir,
			CRUST_SIDECARS_DIR: options.dir,
			...options.env,
		},
	});
	const pid = child.pid;
	const pgid = processGroupOf(pid);
	console.log(
		`spawn: child pid ${pid} pgid=${pgid ?? "(gone)"} leader=${pgid === pid}`,
	);
	const out = await new Response(child.stdout).text();
	const err = await new Response(child.stderr).text();
	await child.exited;
	// Step 1: what is still in the process table at the moment before the restore.
	const alive = groupMembers(pid);
	console.log(
		`pre-restore: child pid ${pid} alive=${!processGone(pid)}; group pids alive=${JSON.stringify(alive)}`,
	);
	// Step 2: kill the whole group, then wait bounded until every member is gone.
	const reap = await killAndReapGroup(pid);
	console.log(
		`reap: before=${JSON.stringify(reap.before)} remaining=${JSON.stringify(reap.remaining)} gone=${reap.gone}`,
	);
	if (!reap.gone) {
		for (const survivor of reap.remaining) console.log(`survivor: ${describePid(survivor)}`);
	}
	return { out, err, exitCode: child.exitCode ?? -1, pid, alive, reap };
}
