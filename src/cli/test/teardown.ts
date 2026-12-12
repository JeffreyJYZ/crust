/**
 * Teardown for one `crust test` run, in the only order that is safe: kill the
 * children (test child first, then the runtime group), reap until they are
 * gone or the grace expires, then SIGKILL what is left, reap again, and only
 * then restore focus. Restoring first would hand the screen back while a
 * dying app can still take it; killing after the restore is the same defect
 * with the steps swapped. A pid still alive after SIGKILL and its settle
 * window is a survivor: the caller fails the run naming it, because a leaked
 * window beside a green verdict is a failed run, not a footnote.
 *
 * Every effect is injected, so a test proves the call order with fakes and
 * never signals a real process. Elapsed time is counted in sleeps handed out,
 * not read from a wall clock, so a fake sleep that resolves instantly still
 * terminates the polls instead of spinning on a frozen clock.
 */

/** How long a SIGTERMed child gets to leave. The perf recorder's grace. */
export const TEARDOWN_GRACE_MS = 5000;
/** How long a SIGKILLed survivor gets before it is reported by name. */
export const TEARDOWN_SETTLE_MS = 2000;
/** The reap poll cadence. */
export const TEARDOWN_POLL_MS = 50;

/** The effects teardown needs, all injectable. */
export interface TeardownIO {
	/** Signal a child's whole process group, falling back to the child alone. */
	signalGroup(pid: number, signal: NodeJS.Signals): void;
	/** Whether a pid is still in the process table. */
	isAlive(pid: number): boolean;
	/** Sleep between reap polls. */
	sleep(ms: number): Promise<void>;
	/** Hand focus back. Called last, after every reap, on every path. */
	restore(): Promise<unknown> | unknown;
	graceMs?: number;
	settleMs?: number;
	pollMs?: number;
}

/** Signal a process group, falling back to the child alone when it is not a leader. */
export function signalGroup(
	pid: number,
	signal: NodeJS.Signals,
	kill: typeof process.kill = process.kill,
): void {
	// Documented gap (Windows): there is no process group to signal, so `kill(-pid)` throws and the
	// fallback aims at the child alone; a child it spawned survives outside the census.
	try {
		kill(-pid, signal);
		return;
	} catch {
		// No group (already gone, or not a leader); aim at the child itself.
	}
	try {
		kill(pid, signal);
	} catch {
		// Nothing left to signal.
	}
}

/** Whether a pid answers signal zero. */
export function alivePid(pid: number, kill: typeof process.kill = process.kill): boolean {
	try {
		kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/**
 * Poll until every pid is gone or `timeoutMs` of sleeps has been handed out.
 * Returns the pids still alive. A pid whose `exited` promise has settled
 * counts as gone even if the OS still lists it, because the parent has
 * reaped it and the entry is already on its way out.
 */
async function reap(
	pids: readonly number[],
	timeoutMs: number,
	io: TeardownIO,
	settled: ReadonlySet<number>,
): Promise<number[]> {
	const pollMs = io.pollMs ?? TEARDOWN_POLL_MS;
	let left = pids.filter((pid) => io.isAlive(pid) && !settled.has(pid));
	let waited = 0;
	while (left.length > 0 && waited < timeoutMs) {
		await io.sleep(pollMs);
		waited += pollMs;
		left = pids.filter((pid) => io.isAlive(pid) && !settled.has(pid));
	}
	return left;
}

/** One child to tear down: its pid, and the promise that settles when the parent reaps it. */
export interface TeardownTarget {
	pid: number;
	exited?: Promise<unknown>;
}

/**
 * Kill, reap, restore — in that order, always. `targets` are signalled in the
 * order given (the caller puts the test child first). Returns the survivors:
 * pids still alive after SIGKILL and the settle window. Restore runs after
 * the reap whether or not survivors remain, and a restore failure never
 * hides them: it is swallowed here because focus is a courtesy, while a
 * survivor is a verdict.
 */
export async function teardownRun(
	targets: readonly TeardownTarget[],
	io: TeardownIO,
): Promise<number[]> {
	const settled = new Set<number>();
	for (const target of targets) {
		target.exited?.then(
			() => settled.add(target.pid),
			() => settled.add(target.pid),
		);
	}
	const pids = targets.map((target) => target.pid).filter((pid) => pid > 0);
	// One microtask tick, so a target whose exit already settled is in `settled` before the first
	// SIGTERM: signalling a pid the OS has recycled is the hazard that set exists to prevent.
	await Promise.resolve();
	const signal = (pid: number, name: NodeJS.Signals): void => {
		try {
			io.signalGroup(pid, name);
		} catch {
			// One wedged target never stops the rest from being signalled.
		}
	};
	for (const pid of pids) if (!settled.has(pid)) signal(pid, "SIGTERM");
	let survivors = await reap(pids, io.graceMs ?? TEARDOWN_GRACE_MS, io, settled);
	if (survivors.length > 0) {
		for (const pid of survivors) signal(pid, "SIGKILL");
		survivors = await reap(survivors, io.settleMs ?? TEARDOWN_SETTLE_MS, io, settled);
	}
	try {
		await io.restore();
	} catch {
		// Focus restore is a courtesy; the survivor verdict above stands.
	}
	return survivors;
}
