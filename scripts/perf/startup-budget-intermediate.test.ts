import { describe, expect, test } from "bun:test";
import { ARMS, PAGE } from "./startup-bare-arms.ts";
import { barePage } from "./startup-bare-capture.ts";
import {
	BUDGET_ARMS,
	type BudgetArm,
	PLAN_ARMS,
	armOrderForRound,
	roundLaunches,
} from "./startup-budget-arms.ts";
import {
	INTERMEDIATE_ARM_SPECS,
	INTERMEDIATE_PAGE,
	SEGMENT_CHAIN,
	segmentDeltas,
} from "./startup-budget-arms-intermediate.ts";
import type { ArmRun } from "./startup-budget-summary.ts";

const run = (totalMs: number): ArmRun => ({ totalMs, afterSnapshotMs: totalMs });
const repeat = (value: number, count = 5): ArmRun[] =>
	Array.from({ length: count }, () => run(value));

describe("the intermediate arm list and plan order", () => {
	test("the plan launches the floor, both intermediates, platform, then app", () => {
		expect(PLAN_ARMS).toEqual(["bare", "webview-only", "bridge-static", "platform", "app"]);
	});

	test("the segment chain is the plan order without the platform arm", () => {
		expect(SEGMENT_CHAIN).toEqual(["bare", "webview-only", "bridge-static", "app"]);
		expect(
			PLAN_ARMS.filter((arm) => (SEGMENT_CHAIN as readonly BudgetArm[]).includes(arm)),
		).toEqual([...SEGMENT_CHAIN]);
	});

	test("every kept round launches each arm once, after its own discarded launch", () => {
		for (let round = 0; round < PLAN_ARMS.length; round++) {
			const order = armOrderForRound(round);
			expect([...order].sort()).toEqual([...PLAN_ARMS].sort());
			const kept = roundLaunches(order)
				.filter((launch) => launch.kept)
				.map((launch) => launch.arm);
			expect(kept).toEqual([...order]);
		}
	});

	test("a prime round keeps nothing in the rotated order", () => {
		expect(armOrderForRound(-1)).toEqual(PLAN_ARMS);
		expect(roundLaunches(armOrderForRound(-1), true).every((launch) => !launch.kept)).toBe(
			true,
		);
	});

	test("both intermediate arms drive the bare driver by their own --arm name", () => {
		expect(INTERMEDIATE_ARM_SPECS["webview-only"]).toEqual({
			driver: "startup-bare.ts",
			extra: ["--arm", "webview-only"],
		});
		expect(INTERMEDIATE_ARM_SPECS["bridge-static"]).toEqual({
			driver: "startup-bare.ts",
			extra: ["--arm", "bridge-static"],
		});
		expect(BUDGET_ARMS["webview-only"].extra).toEqual(["--arm", "webview-only"]);
		expect(BUDGET_ARMS["bridge-static"].extra).toEqual(["--arm", "bridge-static"]);
	});
});

describe("the shared intermediate page", () => {
	test("both arms load the one PAGE constant the bare driver serves and inlines", () => {
		expect(INTERMEDIATE_PAGE).toBe(PAGE);
		expect(barePage()).toBe(INTERMEDIATE_PAGE);
		expect(barePage(true)).not.toBe(INTERMEDIATE_PAGE);
	});

	test("webview-only inlines that page and bridge-static serves it, nothing else differs but transport", () => {
		const webview = ARMS["webview-only"];
		const bridge = ARMS["bridge-static"];
		expect(webview).toEqual({ flags: 32, bridge: false, load: "html" });
		expect(bridge).toEqual({ flags: 32, bridge: true, load: "url" });
		// No injected crust runtime on either arm: the content-world flag stays off.
		expect((webview?.flags ?? 0) & 2).toBe(0);
		expect((bridge?.flags ?? 0) & 2).toBe(0);
	});

	test("webview-only prices the floor webview the floor already builds", () => {
		// bare-launch creates the WKWebView and paints the inline page, so the
		// intermediate arm is that same spec under its chain name.
		expect(ARMS["webview-only"]).toEqual(ARMS["bare-launch"]);
	});
});

describe("segmentDeltas", () => {
	test("names each segment with both arm medians, the paired delta and the load", () => {
		const segments = segmentDeltas(
			{
				bare: repeat(100),
				"webview-only": repeat(103),
				"bridge-static": repeat(110),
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
				name: "bridge-to-app",
				from: "bridge-static",
				to: "app",
				fromP50: 110,
				toP50: 118,
				deltaP50: 8,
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
				app: drift.map((value) => run(value + 20)),
			},
			0,
		);
		expect(segments.map((segment) => segment.deltaP50)).toEqual([4, 5, 11]);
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
					app: repeat(118),
				},
				0,
			),
		).toThrow(/floor-to-webview/);
	});
});
