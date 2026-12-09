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
} from "./startup-budget-arms-intermediate.ts";

describe("the intermediate arm list and plan order", () => {
	test("the plan launches the floor, every intermediate, platform, then app", () => {
		expect(PLAN_ARMS).toEqual([
			"bare",
			"webview-only",
			"bridge-static",
			"bridge-primed",
			"platform",
			"app",
		]);
	});

	test("the segment chain is the plan order without the platform arm", () => {
		expect(SEGMENT_CHAIN).toEqual([
			"bare",
			"webview-only",
			"bridge-static",
			"bridge-primed",
			"app",
		]);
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

	test("every intermediate arm drives the bare driver by its own --arm name", () => {
		for (const arm of ["webview-only", "bridge-static", "bridge-primed"] as const) {
			expect(INTERMEDIATE_ARM_SPECS[arm]).toEqual({
				driver: "startup-bare.ts",
				extra: ["--arm", arm],
			});
			expect(BUDGET_ARMS[arm].extra).toEqual(["--arm", arm]);
		}
	});
});

describe("the shared intermediate page", () => {
	test("every intermediate arm loads the one PAGE constant the bare driver serves and inlines", () => {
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

	test("bridge-primed adds only crust's configuration bits 2 and 8 to bridge-static", () => {
		const primed = ARMS["bridge-primed"];
		const bridge = ARMS["bridge-static"];
		// Flag 2: both user scripts. Flag 8: the primed crust-net scheme handler.
		expect(primed).toEqual({ flags: 42, bridge: true, load: "url" });
		expect((primed?.flags ?? 0) ^ (bridge?.flags ?? 0)).toBe(10);
		expect(primed?.bridge).toBe(bridge?.bridge);
		expect(primed?.load).toBe(bridge?.load);
		expect(primed?.after).toBe(bridge?.after);
		expect(primed?.deferBeforeLoad).toBe(bridge?.deferBeforeLoad);
	});

	test("webview-only prices the floor webview the floor already builds", () => {
		// bare-launch creates the WKWebView and paints the inline page, so the
		// intermediate arm is that same spec under its chain name.
		expect(ARMS["webview-only"]).toEqual(ARMS["bare-launch"]);
	});
});
