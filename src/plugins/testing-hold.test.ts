/**
 * The app-facing hold pair, proved without a GUI: the production and missing-selector refusals,
 * duplicate labels, both release misses, TTL validation, and a happy path through a fake adapter.
 * Lane A's real registry is driven with fake owners and a stepped timer — no window, no focus, no SPI.
 */

import { describe, expect, test } from "bun:test";

import {
	createHoldRegistry,
	HOLD_OCCLUSION_UNAVAILABLE,
	HOLD_PRIME_UNAVAILABLE,
	HOLD_PRODUCTION_UNAVAILABLE,
	holdDuplicateLabel,
	holdExpired,
	holdNotFound,
	isolatedOcclusionOwner,
	isolatedPrimeOwner,
	type OcclusionOwner,
} from "@/platform/darwin/occlusion.ts";
import { createHoldMethods, createTestingPlugin, type HoldSupport } from "./testing";
import type { TestingAdapter } from "./testing-types";

const VIEW = 7;
const web = (_label?: string): number => VIEW;

interface TestSupport extends HoldSupport {
	readonly owners: { occlusion: OcclusionOwner; prime: OcclusionOwner };
}

/** A real registry with isolated owners and a timer that never fires unless a test says so. */
function support(over: Partial<HoldSupport> = {}): TestSupport {
	const occlusion = isolatedOcclusionOwner();
	const prime = isolatedPrimeOwner();
	const registry = createHoldRegistry({
		occlusion,
		prime,
		now: () => 1_000,
		setTimer: () => 1,
		clearTimer: () => {},
	});
	return {
		available: true,
		registry,
		occlusion: () => true,
		prime: () => true,
		owners: { occlusion, prime },
		...over,
	};
}

describe("testing.hold refusals", () => {
	test("a production bundle refuses before any holder is taken", async () => {
		const s = support({ available: false });
		expect(await createHoldMethods(web, s).hold("main", 1000)).toEqual({
			ok: false,
			code: "occlusion-unavailable",
			message: HOLD_PRODUCTION_UNAVAILABLE,
		});
		expect(s.registry.labels()).toEqual([]);
		expect(s.owners.occlusion.holds(VIEW)).toBe(0);
		expect(s.owners.prime.holds(VIEW)).toBe(0);
	});

	test("an absent WebKit selector refuses by name, before any hold survives", async () => {
		const s = support({ occlusion: undefined });
		expect(await createHoldMethods(web, s).hold("main", 1000)).toEqual({
			ok: false,
			code: "occlusion-unavailable",
			message: HOLD_OCCLUSION_UNAVAILABLE,
		});
		expect(s.registry.labels()).toEqual([]);
		expect(s.owners.occlusion.holds(VIEW)).toBe(0);
	});

	test("an absent prime selector refuses and rolls the occlusion holder back", async () => {
		const s = support({ prime: undefined });
		expect(await createHoldMethods(web, s).hold("main", 1000)).toEqual({
			ok: false,
			code: "prime-unavailable",
			message: HOLD_PRIME_UNAVAILABLE,
		});
		expect(s.owners.occlusion.holds(VIEW)).toBe(0);
		expect(s.owners.prime.holds(VIEW)).toBe(0);
	});

	test("a second hold on an active label does not re-key or extend the first", async () => {
		const s = support();
		const methods = createHoldMethods(web, s);
		expect(await methods.hold("main", 1000)).toMatchObject({ ok: true });
		expect(await methods.hold("main", 1000)).toEqual({
			ok: false,
			code: "duplicate-label",
			message: holdDuplicateLabel("main"),
		});
		expect(s.owners.occlusion.holds(VIEW)).toBe(1);
		expect(s.owners.prime.holds(VIEW)).toBe(1);
	});

	test("a label naming no window is a named unknown-window refusal", async () => {
		const missing = createHoldMethods(() => null, support());
		expect(await missing.hold("ghost", 1000)).toEqual({
			ok: false,
			code: "unknown-window",
			message: 'crust: testing.hold: no window labelled "ghost"',
		});
	});
});

describe("testing.release refusals", () => {
	test("a label never held is a named not-found, not a silent no-op", async () => {
		expect(await createHoldMethods(web, support()).release("ghost")).toEqual({
			ok: false,
			code: "not-found",
			message: holdNotFound("ghost"),
		});
	});

	test("a label whose TTL already fired says it expired", async () => {
		let fire: (() => void) | undefined;
		const registry = createHoldRegistry({
			occlusion: isolatedOcclusionOwner(),
			prime: isolatedPrimeOwner(),
			now: () => 1_000,
			setTimer: (fn) => {
				fire = fn;
				return 1;
			},
			clearTimer: () => {},
		});
		const methods = createHoldMethods(web, {
			available: true,
			registry,
			occlusion: () => true,
			prime: () => true,
		});
		expect(await methods.hold("main", 500)).toEqual({
			ok: true,
			label: "main",
			ttlMs: 500,
			expiresAt: 1_500,
		});
		if (fire === undefined) throw new Error("the hold registered no TTL timer");
		fire();
		expect(await methods.release("main")).toEqual({
			ok: false,
			code: "not-found",
			message: holdExpired("main"),
		});
	});
});

describe("the happy path through a fake adapter", () => {
	test("hold takes both bits, the default TTL is 30s, and release drops both", async () => {
		const s = support();
		const methods = createHoldMethods(web, s);
		const adapter: TestingAdapter = {
			evaluate: async () => "",
			hold: methods.hold,
			release: methods.release,
		};
		const plugin = createTestingPlugin(adapter);
		expect(await plugin.commands.hold({ label: "main" })).toEqual({
			ok: true,
			label: "main",
			ttlMs: 30_000,
			expiresAt: 31_000,
		});
		expect(s.owners.occlusion.holds(VIEW)).toBe(1);
		expect(s.owners.prime.holds(VIEW)).toBe(1);
		expect(await plugin.commands.release({ label: "main" })).toEqual({
			ok: true,
			label: "main",
			released: true,
		});
		expect(s.owners.occlusion.holds(VIEW)).toBe(0);
		expect(s.owners.prime.holds(VIEW)).toBe(0);
	});
});
