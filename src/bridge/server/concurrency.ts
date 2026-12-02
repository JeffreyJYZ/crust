/**
 * Admission control for the invoke route. Finding 32: a body used to be buffered and parsed before
 * the capability gate, so a token with no grants could hold many 2 MiB requests in memory at once.
 * A permit is taken before the first byte is read and released when the response is on its way.
 *
 * The ceilings come from a measurement, not taste: one 2 MiB JSON body costs 6.3 MiB of RSS to
 * hold and parse (1.27 ms); 100 at once cost 484.7 MiB (101 ms), ~4.85 MiB each. A 32-invoke
 * per-token ceiling therefore covers an ordinary 8-read or 20-thumbnail burst with room to spare,
 * and a 48-invoke bridge-wide ceiling bounds the worst case to ~233 MiB, about half of the 100-body
 * run. A caller that exceeds either ceiling waits ACQUIRE_WAIT_MS for a slot before a 429, so a
 * burst queues instead of failing.
 */

import { CrustError } from "../errors.ts";

/** In-flight invokes allowed per presenting token. */
export const MAX_IN_FLIGHT_PER_TOKEN = 32;
/** In-flight invokes allowed across the whole bridge. */
export const MAX_IN_FLIGHT_TOTAL = 48;
/** How long an over-ceiling request waits for a slot before it is refused. */
export const ACQUIRE_WAIT_MS = 40;

export interface RequestLimiter {
	/** Resolves with the release when admitted; rejects `too-many-requests` if the wait expires. */
	acquire(token: string): Promise<() => void>;
}

/** For direct callers of `invokeRequest` outside a started bridge: no admission limit. */
export const UNLIMITED: RequestLimiter = {
	acquire: async () => () => {},
};

interface Waiter {
	token: string;
	grant(release: () => void): void;
	refuse(error: Error): void;
	timer: ReturnType<typeof setTimeout>;
}

function tooMany(perToken: number, total: number, waitMs: number): CrustError {
	return new CrustError(
		"too-many-requests",
		`bridge invoke admission: per-token limit ${perToken}, bridge-wide limit ${total}; ` +
			`no slot within ${waitMs}ms`,
	);
}

export function createRequestLimiter(
	perToken: number = MAX_IN_FLIGHT_PER_TOKEN,
	total: number = MAX_IN_FLIGHT_TOTAL,
	waitMs: number = ACQUIRE_WAIT_MS,
): RequestLimiter {
	const byToken = new Map<string, number>();
	const waiting: Waiter[] = [];
	let inFlight = 0;

	const hasSlot = (token: string): boolean =>
		inFlight < total && (byToken.get(token) ?? 0) < perToken;

	const reserve = (token: string): (() => void) => {
		inFlight += 1;
		byToken.set(token, (byToken.get(token) ?? 0) + 1);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			inFlight -= 1;
			const count = (byToken.get(token) ?? 1) - 1;
			if (count === 0) byToken.delete(token);
			else byToken.set(token, count);
			drain();
		};
	};

	// FIFO over waiters, skipping tokens that are still at their own ceiling: one busy page must not
	// starve a different window that is waiting for a bridge-wide slot.
	const drain = (): void => {
		for (let i = 0; i < waiting.length;) {
			const waiter = waiting[i] as Waiter;
			if (!hasSlot(waiter.token)) {
				i += 1;
				continue;
			}
			clearTimeout(waiter.timer);
			waiting.splice(i, 1);
			waiter.grant(reserve(waiter.token));
		}
	};

	return {
		acquire(token) {
			if (hasSlot(token)) return Promise.resolve(reserve(token));
			return new Promise<() => void>((resolve, reject) => {
				const waiter: Waiter = {
					token,
					grant: resolve,
					refuse: reject,
					timer: setTimeout(() => {
						const index = waiting.indexOf(waiter);
						if (index === -1) return;
						waiting.splice(index, 1);
						waiter.refuse(tooMany(perToken, total, waitMs));
					}, waitMs),
				};
				waiting.push(waiter);
				// A permit may have been released between the fast check and enqueueing.
				drain();
			});
		},
	};
}
