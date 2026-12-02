/**
 * 8.1.1: one transient refusal must not latch readiness as rejected forever.
 *
 * The reachable case is a window whose *first* exchange is refused because another window already
 * holds the bridge-wide admission ceiling: the bridge answers 429, the handshake latched `handshaken`
 * on that rejection, and every later `await crust.ready` threw for the life of the document while the
 * window received no events.
 *
 * The rule now: 408/429/503 settle nothing and the caller retries; every other 4xx is a real refusal
 * and stays permanent, because a stale token or a bad origin will not fix itself.
 */
import { describe, expect, test } from "bun:test";
import { installHandshake } from "./handshake.ts";

function probe(): {
	mark: ReturnType<typeof installHandshake>;
	settled: () => { ok: boolean; status?: number };
} {
	let state: { ok: boolean; status?: number } | undefined;
	const mark = installHandshake(
		() => {
			state = { ok: true };
		},
		(reason) => {
			const error = reason as { status?: number } | undefined;
			state = { ok: false, status: error?.status };
		},
	);
	return { mark, settled: () => state ?? { ok: false, status: undefined } };
}

describe("handshake readiness", () => {
	test("a 429 does not latch: a later exchange still resolves ready", () => {
		const { mark, settled } = probe();
		mark(429, "bridge invoke admission: no slot within 40ms");
		expect(settled().status).toBeUndefined(); // still pending, not rejected
		mark(200);
		expect(settled()).toEqual({ ok: true });
	});

	test("a 503 is transient too", () => {
		const { mark, settled } = probe();
		mark(503, "starting");
		expect(settled().status).toBeUndefined();
		mark(200);
		expect(settled()).toEqual({ ok: true });
	});

	test("a stale token's 401 is still permanent", () => {
		const { mark, settled } = probe();
		mark(401, "missing or bad bearer token");
		expect(settled()).toEqual({ ok: false, status: 401 });
		// A later success does not undo a real refusal: the credential is gone.
		mark(200);
		expect(settled()).toEqual({ ok: false, status: 401 });
	});

	test("a 403 bad origin is still permanent", () => {
		const { mark, settled } = probe();
		mark(403, "origin not allowed");
		expect(settled()).toEqual({ ok: false, status: 403 });
	});

	test("a handler's 500 still counts as reachable", () => {
		const { mark, settled } = probe();
		mark(500, "handler blew up");
		expect(settled()).toEqual({ ok: true });
	});
});
