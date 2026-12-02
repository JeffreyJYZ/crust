/**
 * The counter-holding fake `crust:power`'s suites share: a plain object that really holds a counter, so
 * a release is measurable rather than asserted, plus the helper that returns a throw instead of raising
 * it. `power-fake.ts` is the notification-driven fake the event suites use; this one is for the
 * assertion pair, where the held count is the assertion.
 */

import type { PowerAdapter } from "@/plugins/power.ts";

export interface Recorded {
	adapter: PowerAdapter;
	calls: string[];
	held: () => number;
}

/** A plain object that really holds a counter, so a release is measurable rather than asserted. */
export function fake(overrides: Partial<PowerAdapter> = {}): Recorded {
	const calls: string[] = [];
	let held = 0;
	const adapter: PowerAdapter = {
		state: () => ({ onAc: true, batteryPercent: 87, lowPowerMode: false }),
		idleSeconds: () => 12.5,
		preventSleep: (reason) => {
			calls.push(`prevent:${reason}`);
			held += 1;
			return { ok: true, id: held, reason: "assertion held" };
		},
		allowSleep: () => {
			calls.push("allow");
			const released = held > 0;
			held = 0;
			return {
				ok: true,
				released,
				reason: released ? "assertion released" : "no assertion",
			};
		},
		...overrides,
	};
	return { adapter, calls, held: () => held };
}

export async function thrown(run: () => Promise<unknown>): Promise<unknown> {
	try {
		await run();
		return undefined;
	} catch (error) {
		return error;
	}
}
