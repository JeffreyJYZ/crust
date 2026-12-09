import { afterEach, describe, expect, test } from "bun:test";
import {
	bootMark,
	bootMarks,
	bootMarksEnabled,
	clearBootMarks,
	joinMount,
	mountJoinDeferred,
} from "./boot-marks.ts";

const OCCLUSION = "CRUST_STARTUP_PROBE_OCCLUSION";
const TEST = "CRUST_TEST";
const DEFER = "CRUST_STARTUP_DEFER_MOUNT";

afterEach(() => {
	clearBootMarks();
	delete process.env[OCCLUSION];
	delete process.env[TEST];
	delete process.env[DEFER];
});

describe("bootMarksEnabled", () => {
	test("off by default and off with either flag alone", () => {
		expect(bootMarksEnabled({})).toBe(false);
		expect(bootMarksEnabled({ [OCCLUSION]: "1" })).toBe(false);
		expect(bootMarksEnabled({ [TEST]: "1" })).toBe(false);
	});

	test("on only with both flags exactly 1", () => {
		expect(bootMarksEnabled({ [OCCLUSION]: "1", [TEST]: "1" })).toBe(true);
		expect(bootMarksEnabled({ [OCCLUSION]: "true", [TEST]: "1" })).toBe(false);
	});
});

describe("bootMark", () => {
	test("records nothing while the gate is off", () => {
		bootMark("bridgeReady");
		expect(bootMarks()).toEqual({});
	});

	test("the defer experiment needs the probe pair and its own flag, each exactly 1", () => {
		const both = { [OCCLUSION]: "1", [TEST]: "1" };
		expect(mountJoinDeferred({})).toBe(false);
		expect(mountJoinDeferred(both)).toBe(false);
		expect(mountJoinDeferred({ ...both, [DEFER]: "1" })).toBe(true);
		expect(mountJoinDeferred({ [DEFER]: "1" })).toBe(false);
	});

	test("joinMount awaits its task unless the experiment gate is on", async () => {
		const order: string[] = [];
		await joinMount(async () => {
			order.push("task");
		});
		expect(order).toEqual(["task"]);
		process.env[OCCLUSION] = "1";
		process.env[TEST] = "1";
		process.env[DEFER] = "1";
		let release: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		await joinMount(async () => {
			await gate;
			order.push("deferred task");
		});
		expect(order).toEqual(["task"]);
		expect(typeof bootMarks().mountsJoinDeferred).toBe("number");
		release?.();
		await gate;
		expect(order).toEqual(["task", "deferred task"]);
	});

	test("records a wall stamp while the gate is on, and copies cannot mutate the record", () => {
		process.env[OCCLUSION] = "1";
		process.env[TEST] = "1";
		bootMark("bridgeReady");
		const copy = bootMarks();
		expect(typeof copy.bridgeReady).toBe("number");
		copy.bridgeReady = -1;
		expect(bootMarks().bridgeReady).not.toBe(-1);
	});
});
