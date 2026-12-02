/**
 * The shared liveness signal for shell drains and sidecar readers. `progress()` restarts a short
 * quiet window; a hard ceiling anchored at the first `wait()` stops a stream that keeps writing from
 * re-arming that window forever. Both settle callbacks and reader cancellations fire exactly once.
 */

/**
 * How long the readers must see no bytes before the drain is flushed and the reader cancelled.
 * This governs the *post-exit* drain only: while the direct child is still running, a quiet pipe is
 * a live process thinking, not a descendant holding the inherited pipe.
 * The value must outlast a real flush interval, not merely look short: a 100 ms window cancelled a
 * descendant whose writer flushed every 150 ms and kept 1 of 20 rows, and batching emitters commonly
 * flush on 100–250 ms timers.
 */
export const OUTPUT_QUIET_MS = 750;

/**
 * An optional absolute bound, measured from the direct child's exit. There is no default, because a
 * fixed one truncates exactly the honest case: a writer flushing every 150 ms needs 3 s for 20 rows,
 * so a 2 s ceiling kept 13 of 20 no matter how the quiet window was tuned. A descendant that holds a
 * silent pipe is already bounded by the quiet window above; one that keeps *writing* is producing
 * output the caller asked for, and `kill` is what ends it. Pass this only to bound a drain you know
 * is unbounded, and read `truncated` on the record to tell an incomplete stream from a complete one.
 */
export const OUTPUT_MAX_MS: number | undefined = undefined;

export interface Quiet {
	/** A chunk arrived: restart the quiet window for every waiter, never past the ceiling. */
	progress(): void;
	/** Both readers reached EOF: release every waiter now. */
	done(): void;
	/**
	 * The direct child has exited. Only now does a quiet pipe mean "a descendant holds it" rather
	 * than "a live process is thinking", so only now do the window and the ceiling start counting.
	 */
	exited(): void;
	/** Resolve on `done()`, on quiet, or on the ceiling, whichever comes first. */
	wait(): Promise<void>;
	/** Whether the wait ended on its hard ceiling, i.e. the stream is knowingly incomplete. */
	truncated(): boolean;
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
export function createQuiet(windowMs = OUTPUT_QUIET_MS, ceilingMs?: number): Quiet {
	let last = performance.now();
	let deadline: number | undefined;
	let finished = false;
	let childGone = false;
	let settled = false;
	let hitCeiling = false;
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
		// While the direct child runs, its pipe may legitimately be silent for as long as it likes:
		// a chunk arriving is the only thing that restarts a window, so arming one here would cancel
		// a writer whose own flush interval outlasts it.
		if (!childGone) return;
		if (ceilingMs !== undefined && deadline === undefined)
			deadline = performance.now() + ceilingMs;
		const windowLeft = windowMs - (performance.now() - last);
		const ceilingLeft = deadline === undefined ? windowLeft : deadline - performance.now();
		const left = Math.min(windowLeft, ceilingLeft);
		if (left <= 0) {
			if (ceilingLeft <= 0 && windowLeft > 0) hitCeiling = true;
			release(waiter);
			return;
		}
		waiter.timer = setTimeout(() => {
			// The ceiling can be what expires the timer rather than the window.
			if (deadline !== undefined && performance.now() >= deadline) hitCeiling = true;
			release(waiter);
		}, left);
	};
	return {
		progress() {
			last = performance.now();
			if (finished) return;
			// A waiter armed before the exit is already counting; one that was not is left alone.
			for (const waiter of waiters) {
				if (waiter.timer !== undefined) clearTimeout(waiter.timer);
				waiter.timer = undefined;
				arm(waiter);
			}
		},
		exited() {
			if (childGone || finished) return;
			childGone = true;
			last = performance.now();
			for (const waiter of waiters) arm(waiter);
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
		truncated() {
			return hitCeiling;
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
