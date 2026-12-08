import { describe, expect, test } from "bun:test";
import { roundLaunches } from "./startup-budget-arms.ts";

describe("the round launch plan", () => {
	test("measures each arm only after a discarded launch of the same kind", () => {
		const plan = roundLaunches(["app", "bare", "platform"]);
		expect(plan.map((launch) => launch.arm)).toEqual([
			"app",
			"app",
			"bare",
			"bare",
			"platform",
			"platform",
		]);
		expect(plan.map((launch) => launch.kept)).toEqual([false, true, false, true, false, true]);
	});

	test("keeps exactly one sample per arm per round", () => {
		const kept = roundLaunches(["app", "bare", "platform"])
			.filter((launch) => launch.kept)
			.map((launch) => launch.arm);
		expect(kept).toEqual(["app", "bare", "platform"]);
	});

	test("every kept launch is preceded by the same arm, discarded", () => {
		const plan = roundLaunches(["app", "bare", "platform"]);
		for (const [index, launch] of plan.entries()) {
			if (!launch.kept) continue;
			expect(plan[index - 1]).toEqual({ arm: launch.arm, kept: false });
		}
	});
});
