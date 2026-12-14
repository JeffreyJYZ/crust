/**
 * `testing.clickWindow`'s refusals, with no GUI and no focus change: a label the adapter does not
 * own is `unknown-window`, a point outside the surface is `bad-request` before any event is built,
 * and an adapter without the native pair refuses by name.
 */

import { describe, expect, test } from "bun:test";
import { createTestingPlugin } from "./testing";
import type { TestingAdapter } from "./testing-types";

const ctx = { emit: () => {} };

/** A fake surface: 800x600, and a click that records the point it was given. */
function fake(overrides: Partial<TestingAdapter> = {}): {
	adapter: TestingAdapter;
	points: Array<{ x: number; y: number }>;
} {
	const points: Array<{ x: number; y: number }> = [];
	const adapter: TestingAdapter = {
		evaluate: async () => "",
		windowBounds: () => ({ width: 800, height: 600 }),
		clickWindow: async (_label, x, y) => {
			points.push({ x, y });
			return {
				ok: true,
				before: "/",
				after: "/#go",
				changed: true,
				hasFocus: false,
				hitView: "WKWebView",
				hitIsTarget: true,
			};
		},
		...overrides,
	};
	return { adapter, points };
}

describe("testing.clickWindow arguments", () => {
	test("a point outside the surface is refused before any event", async () => {
		const { adapter, points } = fake();
		const answer = await createTestingPlugin(adapter).commands.clickWindow({
			x: 900,
			y: 10,
		});
		expect(answer).toMatchObject({ ok: false, code: "bad-request" });
		expect(points).toEqual([]);
	});

	test("a negative point is outside too", async () => {
		const { adapter } = fake();
		await expect(
			createTestingPlugin(adapter).commands.clickWindow({ x: -1, y: 10 }),
		).resolves.toMatchObject({ ok: false, code: "bad-request" });
	});

	test("a non-numeric point is a caller bug", async () => {
		const { adapter } = fake();
		await expect(
			createTestingPlugin(adapter).commands.clickWindow({
				x: Number.NaN,
				y: 10,
			} as never),
		).rejects.toMatchObject({ code: "bad-request" });
	});
});

describe("testing.clickWindow routing", () => {
	test("a label the adapter does not own is unknown-window", async () => {
		const { adapter } = fake({ windowBounds: () => null });
		const answer = await createTestingPlugin(adapter).commands.clickWindow({
			label: "ghost",
			x: 1,
			y: 1,
		});
		expect(answer).toMatchObject({ ok: false, code: "unknown-window" });
	});

	test("a throwing resolver is unknown-window, not a crash", async () => {
		const { adapter } = fake({
			windowBounds: () => {
				throw new Error('no open window "ghost"');
			},
		});
		const answer = await createTestingPlugin(adapter).commands.clickWindow({
			label: "ghost",
			x: 1,
			y: 1,
		});
		expect(answer).toMatchObject({ ok: false, code: "unknown-window" });
	});

	test("an adapter without the pair is not-implemented, naming both calls", async () => {
		const answer = await createTestingPlugin({
			evaluate: async () => "",
		}).commands.clickWindow({ x: 1, y: 1 });
		expect(answer).toMatchObject({ ok: false, code: "not-implemented" });
	});

	test("a point inside reaches the surface and reports the navigation", async () => {
		const { adapter, points } = fake();
		const answer = await createTestingPlugin(adapter).commands.clickWindow({
			x: 20,
			y: 30,
		});
		expect(answer).toMatchObject({ ok: true, changed: true, hasFocus: false });
		expect(points).toEqual([{ x: 20, y: 30 }]);
	});
});
