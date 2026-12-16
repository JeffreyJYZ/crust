/**
 * Multiple adapters are reachable through the exported factory, and C holds one sink pointer.
 * These tests use a fake symbol table, so no C unit is compiled and no notification is registered.
 * Each test supplies its own provider, so it records its own sink writes and listener calls.
 */

import { describe, expect, test } from "bun:test";
import { darwinPowerEvents, POWER_EVENT_KIND } from "./power-events.ts";
import type { PowerUnit } from "./power-ffi.ts";

interface Fake {
	provider: () => PowerUnit;
	probe: { sinks: number[]; watched: number[] };
}

/** One fake unit shared by the adapters under test, emulating C's single global sink. */
function sharedUnit(watch = 1): Fake {
	const sinks: number[] = [];
	const watched: number[] = [];
	const unit = {
		symbols: {
			crust_power_set_sink: (pointer: number) => sinks.push(pointer),
			crust_power_watch: (kind: number) => {
				watched.push(kind);
				return watch;
			},
		},
	} as unknown as PowerUnit;
	return { provider: () => unit, probe: { sinks, watched } };
}

describe("darwin power events with multiple adapters", () => {
	test("two adapters share one native sink, and each still registers its kind", () => {
		const { provider, probe } = sharedUnit();
		const a = darwinPowerEvents(provider);
		const b = darwinPowerEvents(provider);
		a.onSleep(() => {});
		b.onSleep(() => {});

		expect(probe.sinks).toHaveLength(1);
		expect(new Set(probe.sinks).size).toBe(1);
		expect(probe.watched.filter((kind) => kind === POWER_EVENT_KIND.sleep)).toHaveLength(2);
	});

	test("one event reaches the listeners of both adapters", () => {
		const { provider } = sharedUnit();
		const a = darwinPowerEvents(provider);
		const b = darwinPowerEvents(provider);
		const seen: string[] = [];
		a.onSleep(() => seen.push("a"));
		b.onSleep(() => seen.push("b"));

		a.fire(POWER_EVENT_KIND.sleep);
		expect(seen).toEqual(["a", "b"]);
	});

	test("re-arming one adapter replaces only its own listener", () => {
		const { provider } = sharedUnit();
		const a = darwinPowerEvents(provider);
		const b = darwinPowerEvents(provider);
		const seen: string[] = [];
		a.onSleep(() => seen.push("a1"));
		a.onSleep(() => seen.push("a2"));
		b.onSleep(() => seen.push("b"));

		a.fire(POWER_EVENT_KIND.sleep);
		expect(seen).toEqual(["a2", "b"]);
	});

	test("a throwing listener does not stop delivery to the other adapter", () => {
		const { provider } = sharedUnit();
		const a = darwinPowerEvents(provider);
		const b = darwinPowerEvents(provider);
		const seen: string[] = [];
		a.onWake(() => {
			throw new Error("the first adapter's handler failed");
		});
		b.onWake(() => seen.push("b"));

		expect(() => a.fire(POWER_EVENT_KIND.wake)).not.toThrow();
		expect(seen).toEqual(["b"]);
	});
});
