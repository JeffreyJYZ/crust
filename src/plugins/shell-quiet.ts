/**
 * The shared liveness signal for shell drains and sidecar readers. `progress()` restarts a short
 * quiet window; a hard ceiling anchored at the first `wait()` stops a stream that keeps writing from
 * re-arming that window forever. Both settle callbacks and reader cancellations fire exactly once.
 */

/**
 * Once the direct child exits, a descendant may keep the inherited pipe open. Settle when the
 * drains go quiet, not on a fixed deadline measured from the exit: a large buffer still arriving
 * must keep the answer open, or the tail is dropped.
 */
export const OUTPUT_QUIET_MS = 100;

/** Absolute bound from the first `wait()`; a continuous writer cannot extend it. */
export const OUTPUT_MAX_MS = 2000;

export interface Quiet {
	/** A chunk arrived: restart the quiet window for every waiter, never past the ceiling. */
	progress(): void;
	/** Both readers reached EOF: release every waiter now. */
	done(): void;
	/** Resolve on `done()`, on quiet, or on the ceiling, whichever comes first. */
	wait(): Promise<void>;
	/** Called once when the wait settles, so a drain can flush its partial line. */
	onSettle(callback: () => void): void;
	/** Called once after the settle callbacks, so a reader can be cancelled. */
	onCancel(callback: () => void): void;
}

interface Waiter {
	resolve: () => void;
	timer?: ReturnType<typeof setTimeout>;
}

/** One shared idle signal for both drains; every caller gets its own re-armable waiter. */
export function createQuiet(windowMs = OUTPUT_QUIET_MS, ceilingMs = OUTPUT_MAX_MS): Quiet {
	let last = performance.now();
	let deadline: number | undefined;
	let finished = false;
	let settled = false;
	const waiters = new Set<Waiter>();
	const settling: Array<() => void> = [];
	const cancelling: Array<() => void> = [];
	const fire = (): void => {
		if (settled) return;
		settled = true;
		for (const callback of settling) callback();
		for (const callback of cancelling) callback();
	};
	const release = (waiter: Waiter): void => {
		if (waiter.timer !== undefined) clearTimeout(waiter.timer);
		waiters.delete(waiter);
		fire();
		waiter.resolve();
	};
	const arm = (waiter: Waiter): void => {
		if (finished) {
			release(waiter);
			return;
		}
		deadline ??= performance.now() + ceilingMs;
		const left = Math.min(windowMs - (performance.now() - last), deadline - performance.now());
		if (left <= 0) {
			release(waiter);
			return;
		}
		waiter.timer = setTimeout(() => release(waiter), left);
	};
	return {
		progress() {
			last = performance.now();
			if (finished) return;
			for (const waiter of waiters) {
				if (waiter.timer !== undefined) clearTimeout(waiter.timer);
				waiter.timer = undefined;
				arm(waiter);
			}
		},
		done() {
			finished = true;
			fire();
			for (const waiter of [...waiters]) release(waiter);
		},
		wait() {
			return new Promise<void>((resolve) => {
				const waiter: Waiter = { resolve };
				waiters.add(waiter);
				arm(waiter);
			});
		},
		onSettle(callback) {
			if (settled) callback();
			else settling.push(callback);
		},
		onCancel(callback) {
			if (settled) callback();
			else cancelling.push(callback);
		},
	};
}
