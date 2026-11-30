/**
 * The hold registry, proven without WebKit: fake owners and a stepped clock show that TTL, explicit
 * release, close and quit restore both private bits, and that one holder never restores another's.
 * These tests import `occlusion.ts`, the facade that owns the singleton, so an import cycle would
 * fail here before any assertion runs.
 */
import { describe, expect, test } from "bun:test";
import {
	createHoldRegistry,
	HOLD_DEFAULT_TTL_MS,
	HOLD_MAX_TTL_MS,
	HOLD_OCCLUSION_UNAVAILABLE,
	HOLD_PRIME_UNAVAILABLE,
	holdBadTtl,
	holdDuplicateLabel,
	holdExpired,
	holdNotFound,
	isolatedOcclusionOwner,
	isolatedPrimeOwner,
	type OcclusionSender,
} from "./occlusion.ts";

/** A clock with no wall time, so expiry is stepped rather than waited for. */
function clock() {
	let now = 0;
	let next = 1;
	const tasks = new Map<number, { fn: () => void; at: number }>();
	return {
		now: () => now,
		setTimer: (fn: () => void, ms: number) => {
			const id = next++;
			tasks.set(id, { fn, at: now + ms });
			return id;
		},
		clearTimer: (id: unknown) => void tasks.delete(id as number),
		advance(ms: number) {
			now += ms;
			for (const [id, task] of [...tasks]) {
				if (task.at > now) continue;
				tasks.delete(id);
				task.fn();
			}
		},
		pending: () => tasks.size,
	};
}

function rig(options: { occlusion?: boolean; prime?: boolean } = {}) {
	const occlusionCalls: string[] = [];
	const primeCalls: string[] = [];
	const occlusion = isolatedOcclusionOwner();
	const prime = isolatedPrimeOwner();
	const sender =
		(calls: string[], available: boolean): OcclusionSender =>
		(view, enabled) => {
			calls.push(`${enabled ? "on" : "off"}:${view}`);
			return available;
		};
	const timer = clock();
	const registry = createHoldRegistry({
		occlusion,
		prime,
		now: timer.now,
		setTimer: timer.setTimer,
		clearTimer: timer.clearTimer,
	});
	const request = (label: string, ttlMs = 1000) => ({
		label,
		view: 7,
		ttlMs,
		occlusion: sender(occlusionCalls, options.occlusion ?? true),
		prime: sender(primeCalls, options.prime ?? true),
	});
	return { registry, occlusion, occlusionCalls, primeCalls, timer, request };
}

describe("the app-facing hold registry", () => {
	test("both bits stay up until release; a capture inside the hold sends nothing", () => {
		const r = rig();
		expect(r.registry.acquire(r.request("probe"))).toEqual({
			ok: true,
			label: "probe",
			ttlMs: 1000,
			expiresAt: 1000,
		});
		expect(r.occlusionCalls).toEqual(["off:7"]);
		expect(r.primeCalls).toEqual(["on:7"]); // NSWindow's setter is inverted by the registry
		const capture = Symbol("capture");
		const captureSend: OcclusionSender = (view, enabled) => {
			r.occlusionCalls.push(`capture ${enabled}:${view}`);
			return true;
		};
		expect(r.occlusion.acquire(7, capture, captureSend)).toBe(true);
		expect(r.occlusionCalls).toEqual(["off:7"]);
		r.occlusion.release(7, capture);
		expect(r.occlusionCalls).toEqual(["off:7"]);
		expect(r.registry.release("probe")).toEqual({ ok: true, label: "probe", released: true });
		expect(r.occlusionCalls).toEqual(["off:7", "on:7"]);
		expect(r.primeCalls).toEqual(["on:7", "off:7"]);
	});

	test("TTL expiry restores both bits, answers expired, and frees the label", () => {
		const r = rig();
		expect(r.registry.acquire(r.request("ttl", 250)).ok).toBe(true);
		expect(r.timer.pending()).toBe(1);
		r.timer.advance(249);
		expect(r.occlusionCalls).toEqual(["off:7"]);
		r.timer.advance(1);
		expect(r.occlusionCalls).toEqual(["off:7", "on:7"]);
		expect(r.primeCalls).toEqual(["on:7", "off:7"]);
		expect(r.timer.pending()).toBe(0);
		expect(r.registry.release("ttl")).toEqual({
			ok: false,
			code: "not-found",
			message: holdExpired("ttl"),
		});
		expect(r.registry.acquire(r.request("ttl")).ok).toBe(true);
	});

	test("an active label is not replaced or extended by a second hold", () => {
		const r = rig();
		expect(r.registry.acquire(r.request("dup")).ok).toBe(true);
		expect(r.registry.acquire(r.request("dup", 5000))).toEqual({
			ok: false,
			code: "duplicate-label",
			message: holdDuplicateLabel("dup"),
		});
		expect(r.timer.pending()).toBe(1);
		expect(r.registry.labels()).toEqual(["dup"]);
	});

	test("a failed second owner rolls the first back; a missing selector takes nothing", () => {
		const noPrime = rig({ prime: false });
		expect(noPrime.registry.acquire(noPrime.request("p"))).toEqual({
			ok: false,
			code: "prime-unavailable",
			message: HOLD_PRIME_UNAVAILABLE,
		});
		expect(noPrime.occlusionCalls).toEqual(["off:7", "on:7"]);
		// The owner sends once to learn the selector is gone, then records no holder.
		expect(noPrime.primeCalls).toEqual(["on:7"]);
		const noOcclusion = rig({ occlusion: false });
		expect(noOcclusion.registry.acquire(noOcclusion.request("o"))).toEqual({
			ok: false,
			code: "occlusion-unavailable",
			message: HOLD_OCCLUSION_UNAVAILABLE,
		});
		expect(noOcclusion.occlusionCalls).toEqual(["off:7"]);
		expect(noOcclusion.primeCalls).toEqual([]);
		expect(noOcclusion.timer.pending()).toBe(0);
	});

	test("bad TTLs are refused, never clamped; an unknown release is named", () => {
		const r = rig();
		for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, HOLD_MAX_TTL_MS + 1]) {
			expect(r.registry.acquire(r.request("bad", bad))).toEqual({
				ok: false,
				code: "bad-request",
				message: holdBadTtl(bad),
			});
		}
		expect(r.registry.labels()).toEqual([]);
		expect(r.registry.release("never")).toEqual({
			ok: false,
			code: "not-found",
			message: holdNotFound("never"),
		});
		expect(HOLD_DEFAULT_TTL_MS).toBe(30_000);
	});

	test("overlapping holds restore only on the last release; close and quit clear the rest", () => {
		const r = rig();
		expect(r.registry.acquire(r.request("a")).ok).toBe(true);
		expect(r.registry.acquire(r.request("b")).ok).toBe(true);
		expect(r.occlusionCalls).toEqual(["off:7"]);
		expect(r.registry.release("a")).toEqual({ ok: true, label: "a", released: true });
		expect(r.occlusionCalls).toEqual(["off:7"]); // b still holds the bit up
		r.registry.releaseView(7);
		expect(r.occlusionCalls).toEqual(["off:7", "on:7"]);
		expect(r.primeCalls).toEqual(["on:7", "off:7"]);
		expect(r.timer.pending()).toBe(0);
		expect(r.registry.acquire(r.request("c")).ok).toBe(true);
		r.registry.releaseAll();
		expect(r.registry.labels()).toEqual([]);
		expect(r.timer.pending()).toBe(0);
	});
});
