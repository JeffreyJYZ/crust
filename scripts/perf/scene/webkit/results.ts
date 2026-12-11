/**
 * The page-to-harness result channel. The bridge does not await a promise, so every mode posts its
 * row to the probe's own HTTP server and a waiter is woken by that POST. No polling loop: one
 * deadline timer per wait, cleared by the wake.
 */
export interface ResultChannel {
	push: (value: unknown) => void;
	received: () => unknown[];
	/** Resolve with the first `count` results, or reject at `deadlineMs`. */
	waitFor: (count: number, deadlineMs: number) => Promise<unknown[]>;
}

export function createResultChannel(): ResultChannel {
	const items: unknown[] = [];
	let waiter: { count: number; resolve: (value: unknown[]) => void } | null =
		null;
	const push = (value: unknown): void => {
		items.push(value);
		if (waiter !== null && items.length >= waiter.count) {
			const done = waiter;
			waiter = null;
			done.resolve(items.slice(0, done.count));
		}
	};
	const waitFor = (count: number, deadlineMs: number): Promise<unknown[]> =>
		new Promise((resolve, reject) => {
			if (items.length >= count) {
				resolve(items.slice(0, count));
				return;
			}
			const timer = setTimeout(() => {
				waiter = null;
				reject(
					new Error(
						`timed out waiting for ${count} result(s), got ${items.length}`,
					),
				);
			}, deadlineMs);
			waiter = {
				count,
				resolve: (value) => {
					clearTimeout(timer);
					resolve(value);
				},
			};
		});
	return { push, received: () => items.slice(), waitFor };
}
