import { describe, expect, test } from "bun:test";
import { segmentDeltas } from "./startup-budget-arms-intermediate.ts";
import type { ArmRun } from "./startup-budget-summary.ts";

const run = (totalMs: number): ArmRun => ({ totalMs, afterSnapshotMs: totalMs });
const repeat = (value: number, count = 5): ArmRun[] =>
	Array.from({ length: count }, () => run(value));

describe("segmentDeltas", () => {
	test("names each segment with both arm medians, the paired delta and the load", () => {
		const segments = segmentDeltas(
			{
				bare: repeat(100),
				"webview-only": repeat(103),
				"bridge-static": repeat(110),
				"bridge-primed": repeat(112),
				app: repeat(118),
			},
			1.234,
		);
		expect(segments).toEqual([
			{
				name: "floor-to-webview",
				from: "bare",
				to: "webview-only",
				fromP50: 100,
				toP50: 103,
				deltaP50: 3,
				load: 1.23,
			},
			{
				name: "webview-to-bridge",
				from: "webview-only",
				to: "bridge-static",
				fromP50: 103,
				toP50: 110,
				deltaP50: 7,
				load: 1.23,
			},
			{
				name: "bridge-to-primed",
				from: "bridge-static",
				to: "bridge-primed",
				fromP50: 110,
				toP50: 112,
				deltaP50: 2,
				load: 1.23,
			},
			{
				name: "primed-to-app",
				from: "bridge-primed",
				to: "app",
				fromP50: 112,
				toP50: 118,
				deltaP50: 6,
				load: 1.23,
			},
		]);
	});

	test("pairs round by round, so shared drift cancels out of each delta", () => {
		const drift = [100, 200, 100, 200, 100];
		const segments = segmentDeltas(
			{
				bare: drift.map(run),
				"webview-only": drift.map((value) => run(value + 4)),
				"bridge-static": drift.map((value) => run(value + 9)),
				"bridge-primed": drift.map((value) => run(value + 13)),
				app: drift.map((value) => run(value + 20)),
			},
			0,
		);
		expect(segments.map((segment) => segment.deltaP50)).toEqual([4, 5, 4, 7]);
	});

	test("refuses a missing or unpaired arm by name", () => {
		expect(() => segmentDeltas({ bare: repeat(100) }, 0)).toThrow(
			/webview-to-bridge|floor-to-webview/,
		);
		expect(() =>
			segmentDeltas(
				{
					bare: repeat(100),
					"webview-only": repeat(103, 4),
					"bridge-static": repeat(110),
					"bridge-primed": repeat(112),
					app: repeat(118),
				},
				0,
			),
		).toThrow(/floor-to-webview/);
		const full = {
			bare: repeat(100),
			"webview-only": repeat(103),
			"bridge-static": repeat(110),
			"bridge-primed": repeat(112),
			app: repeat(118),
		};
		expect(() => segmentDeltas({ ...full, "bridge-primed": undefined }, 0)).toThrow(
			/bridge-to-primed/,
		);
	});
});
