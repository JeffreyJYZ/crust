/**
 * The sweep focus wrapper proven with fake IO only: no app is activated, no GUI is launched and
 * no real window is touched. The fake records the order capture, run, restore so the capture
 * before any activation claim is checked against the recorded sequence, not asserted in prose.
 */
import { describe, expect, test } from "bun:test";

import { killAndReapGroup, runSweepWithFocus, type SweepFocusIo } from "./butter-sweep-focus.ts";
import { type CapturedFocus } from "./harness/guard.ts";
import type { RestoreResult } from "./harness/focus.ts";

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

	test("a failed capture skips the restore entirely", async () => {
		const { io, order, restored } = fakeIo(async () => undefined);
		const value = await runSweepWithFocus(
			async () => {
				order.push("run");
				return 7;
			},
			{ io },
		);
		expect(value).toBe(7);
		expect(order).toEqual(["capture", "run"]);
		expect(restored).toEqual([]);
	});

	test("a capture that throws skips the restore entirely", async () => {
		const { io, order, restored } = fakeIo(async () => {
			throw new Error("frontmost unreadable");
		});
		await runSweepWithFocus(
			async () => {
				order.push("run");
			},
			{ io },
		);
		expect(order).toEqual(["capture", "run"]);
		expect(restored).toEqual([]);
	});

	test("an explicit fallback still restores when capture fails", async () => {
		const { io, order, restored } = fakeIo(async () => undefined);
		await runSweepWithFocus(
			async () => {
				order.push("run");
			},
			{ io, fallback: "Ghostty" },
		);
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([{ name: "Ghostty", fullscreen: false }]);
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

	test("activation off still restores a non-fullscreen captured app", async () => {
		const { io, order, restored } = fakeIo(async () => captured);
		await runSweepWithFocus(
			async () => {
				order.push("run");
			},
			{ io, activated: false },
		);
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([captured]);
	});

	test("activation on restores a fullscreen captured app", async () => {
		const fullscreen: CapturedFocus = { name: "Brave", fullscreen: true };
		const { io, order, restored } = fakeIo(async () => fullscreen);
		await runSweepWithFocus(
			async () => {
				order.push("run");
			},
			{ io, activated: true },
		);
		expect(order).toEqual(["capture", "run", "restore"]);
		expect(restored).toEqual([fullscreen]);
	});
});

describe("killAndReapGroup, fake pids only", () => {
	test("kills the whole process group and reports it drained", async () => {
		const killed: number[] = [];
		const reads = [[100, 101], [], []];
		let read = 0;
		const result = await killAndReapGroup(4242, {
			kill: (group) => killed.push(group),
			members: () => reads[Math.min(read++, reads.length - 1)] ?? [],
			attempts: 2,
			delayMs: 1,
			sleep: async () => {},
		});
		expect(result).toEqual({ gone: true, before: [100, 101], remaining: [] });
		expect(killed).toEqual([4242]);
	});

	test("reports the survivors when the group never drains inside the bound", async () => {
		const killed: number[] = [];
		const result = await killAndReapGroup(4243, {
			kill: (group) => killed.push(group),
			members: () => [7],
			attempts: 2,
			delayMs: 5,
			sleep: async () => {},
		});
		expect(result.gone).toBe(false);
		expect(result.remaining).toEqual([7]);
		expect(killed).toEqual([4243]);
	});

	test("the wrapper uses the verified restore and reports the app it actually saw", async () => {
		const order: string[] = [];
		const results: (RestoreResult | undefined)[] = [];
		const io: SweepFocusIo = {
			capture: async () => {
				order.push("capture");
				return captured;
			},
			restore: async () => {
				order.push("restore");
			},
			restoreVerified: async (target) => {
				order.push("verified");
				return { restored: true, actual: target.name };
			},
		};
		await runSweepWithFocus(
			async () => {
				order.push("run");
			},
			{ io, onRestored: (result) => results.push(result) },
		);
		expect(order).toEqual(["capture", "run", "verified"]);
		expect(results).toEqual([{ restored: true, actual: "Brave" }]);
	});
});
