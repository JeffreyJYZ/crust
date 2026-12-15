/**
 * A surface's navigation decision is process-wide state keyed by its webview pointer. Every close
 * route must drop it: a host-window release and a stale-surface detection never call `browser.close`,
 * and a pointer reused by a later surface must not inherit the previous page's decision.
 */
import { describe, expect, test } from "bun:test";
import { FakeNative, ports } from "./browser-adapter-fixture.ts";
import { darwinBrowserAdapter } from "./browser.ts";
import { askDecision, decideFor, decisionCount } from "./browser-navigation-policy.ts";
import { type Surface, SurfaceStore, releaseSurfacesFor, teardown } from "./browser-surface.ts";
import type { BrowserBounds } from "@/plugins/browser";

const WEB_A = 0x9a01;
const WEB_B = 0x9a02;
const WEB_C = 0x9a03;
const WEB_D = 0x9a04;
const WEB_E = 0x9a05;
const URL = "https://example.test/";
const BOUNDS: BrowserBounds = { x: 0, y: 0, width: 320, height: 200 };

function surface(web: number, owner = "main"): Surface {
	return { label: `surface-${web.toString(16)}`, web, view: web + 1, owner };
}

describe("every surface teardown drops its navigation decision", () => {
	test("a direct teardown deregisters the decision", () => {
		const before = decisionCount();
		decideFor(WEB_A, () => false);
		expect(askDecision(WEB_A, URL)).toBe(false);
		expect(decisionCount()).toBe(before + 1);
		teardown(surface(WEB_A), ports(new FakeNative()));
		expect(decisionCount()).toBe(before);
		expect(askDecision(WEB_A, URL)).toBe(true);
	});

	test("a host-window release drops each owned surface's decision", () => {
		const before = decisionCount();
		const store = new SurfaceStore();
		const a = surface(WEB_B);
		const b = surface(WEB_C, "other");
		store.set(a);
		store.set(b);
		decideFor(WEB_B, () => false);
		decideFor(WEB_C, () => false);
		expect(decisionCount()).toBe(before + 2);
		releaseSurfacesFor("main", store, ports(new FakeNative()));
		expect(store.has(a.label)).toBe(false);
		expect(store.has(b.label)).toBe(true);
		expect(decisionCount()).toBe(before + 1);
		expect(askDecision(WEB_B, URL)).toBe(true);
		expect(askDecision(WEB_C, URL)).toBe(false);
		decideFor(WEB_C, undefined);
	});

	test("the stale-surface mine path deregisters before answering absent", () => {
		const before = decisionCount();
		const store = new SurfaceStore();
		const stale = surface(WEB_D);
		store.set(stale);
		decideFor(WEB_D, () => false);
		const p = { ...ports(new FakeNative()), windowOpen: () => false };
		const answer = store.mine(stale.label, p);
		expect("ok" in answer && answer.ok).toBe(false);
		expect(store.has(stale.label)).toBe(false);
		expect(decisionCount()).toBe(before);
		expect(askDecision(WEB_D, URL)).toBe(true);
	});

	test("browser.close stays idempotent when teardown also deregisters", () => {
		const before = decisionCount();
		const adapter = darwinBrowserAdapter(ports(new FakeNative()));
		const opened = adapter.open({ label: "closed", url: URL, bounds: BOUNDS });
		expect("ok" in opened).toBe(true);
		// The adapter registers its own decision only when the caller supplies one; a gated page
		// is simulated by registering for the same webview the fixture just handed out.
		decideFor(0x400, () => false);
		expect(decisionCount()).toBe(before + 1);
		expect(adapter.close("closed")).toEqual({ ok: true, closed: true });
		expect(decisionCount()).toBe(before);
		expect(askDecision(0x400, URL)).toBe(true);
	});

	test("a missing webview pointer is a safe no-op", () => {
		const before = decisionCount();
		decideFor(undefined, () => false);
		decideFor(null, undefined);
		const broken = { ...surface(WEB_E), web: undefined } as unknown as Surface;
		teardown(broken, ports(new FakeNative()));
		expect(decisionCount()).toBe(before);
	});
});
