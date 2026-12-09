/**
 * The sweep focus wrapper proven with fake IO only: no app is activated, no GUI is launched and
 * no real window is touched. The fake records the order capture, run, restore so the capture
 * before any activation claim is checked against the recorded sequence, not asserted in prose.
 */
import { describe, expect, test } from "bun:test";

import { runSweepWithFocus, type SweepFocusIo } from "./butter-sweep-focus.ts";
import { FALLBACK_APP, type CapturedFocus } from "./harness/guard.ts";

function fakeIo(capture: () => Promise<CapturedFocus | undefined>): {
	io: SweepFocusIo;
	order: string[];
	restored: CapturedFocus[];
} {
	const order: string[] = [];
	const restored: CapturedFocus[] = [];
	const io: SweepFocusIo = {
		capture: async () => {
			order.push("capture");
			return capture();
		},
		restore: async (target) => {
			order.push("restore");
			restored.push(target);
		},
	};
	return { io, order, restored };
}

const captured: CapturedFocus = { name: "Brave", fullscreen: false };

describe("runSweepWithFocus, fake IO only", () => {
	test("a normal run captures before the run and restores the captured app", async () => {
		const { io, order, restored } = fakeIo(async () => captured);
		const value = await runSweepWithFocus(
			async () => {
				order.push("run");
				return "done";
			},
			{ io },
		);
		expect(value).toBe("done");
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([captured]);
	});

	test("a run that throws still restores the captured app", async () => {
		const { io, order, restored } = fakeIo(async () => captured);
		await expect(
			runSweepWithFocus(
				async () => {
					order.push("run");
					throw new Error("assertion failed in the sweep body");
				},
				{ io },
			),
		).rejects.toThrow("assertion failed in the sweep body");
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([captured]);
	});

	test("a failed capture restores the named fallback instead of doing nothing", async () => {
		const { io, order, restored } = fakeIo(async () => undefined);
		const value = await runSweepWithFocus(
			async () => {
				order.push("run");
				return 7;
			},
			{ io },
		);
		expect(value).toBe(7);
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([{ name: FALLBACK_APP, fullscreen: false }]);
	});

	test("a capture that throws restores the named fallback instead of doing nothing", async () => {
		const { io, order, restored } = fakeIo(async () => {
			throw new Error("frontmost unreadable");
		});
		await runSweepWithFocus(
			async () => {
				order.push("run");
			},
			{ io },
		);
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([{ name: FALLBACK_APP, fullscreen: false }]);
	});

	test("with restore off nothing is captured or restored", async () => {
		const { io, order, restored } = fakeIo(async () => captured);
		const value = await runSweepWithFocus(
			async () => {
				order.push("run");
				return "plain";
			},
			{ io, restore: false },
		);
		expect(value).toBe("plain");
		expect(order).toEqual(["run"]);
		expect(restored).toEqual([]);
	});
});
