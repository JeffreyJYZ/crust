import { readFileSync } from "node:fs";
import { afterEach, describe, expect, test } from "bun:test";
import {
	bootCpuMarks,
	bootMark,
	bootMarks,
	bootMarksEnabled,
	clearBootMarks,
	joinMount,
	mountJoinDeferred,
} from "./boot-marks-lazy.ts";

const OCCLUSION = "CRUST_STARTUP_PROBE_OCCLUSION";
const TEST = "CRUST_TEST";
const DEFER = "CRUST_STARTUP_DEFER_MOUNT";

afterEach(() => {
	clearBootMarks();
	delete process.env[OCCLUSION];
	delete process.env[TEST];
	delete process.env[DEFER];
});

describe("shipped boot graph", () => {
	test("the mark sites import no probe module statically, so a gate-off boot evaluates none", () => {
		const sites = ["src/app.ts", "src/runtime-plugins.ts", "src/platform/darwin/appkit.ts"];
		const probe =
			/^[ \t]*import\s[^;]*?from\s+["'](?:@\/|\.\/)(?:boot-marks\.ts|cpu-rusage\.ts)["']/m;
		for (const site of sites) {
			const text = readFileSync(new URL(`../${site}`, import.meta.url), "utf8");
			expect(text).not.toMatch(probe);
		}
	});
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

	test("the gate answer is cached on the first mark, so a mid-process toggle cannot split a sample", () => {
		process.env[OCCLUSION] = "1";
		process.env[TEST] = "1";
		bootMark("bridgeReady");
		delete process.env[OCCLUSION];
		delete process.env[TEST];
		bootMark("platformStarted");
		expect(typeof bootMarks().bridgeReady).toBe("number");
		expect(typeof bootMarks().platformStarted).toBe("number");
		clearBootMarks();
		bootMark("launchBegun");
		expect(bootMarks()).toEqual({});
	});

	test("a gate first read while off stays off until the records are cleared", () => {
		bootMark("bridgeReady");
		process.env[OCCLUSION] = "1";
		process.env[TEST] = "1";
		bootMark("platformStarted");
		expect(bootMarks()).toEqual({});
		clearBootMarks();
		bootMark("platformStarted");
		expect(typeof bootMarks().platformStarted).toBe("number");
	});

	test("a repeated mark keeps the first stamp, so a second mount cannot rewrite the boot", () => {
		process.env[OCCLUSION] = "1";
		process.env[TEST] = "1";
		bootMark("bridgeReady");
		const first = bootMarks().bridgeReady;
		bootMark("bridgeReady");
		expect(bootMarks().bridgeReady).toBe(first);
	});

	test.skipIf(process.platform !== "darwin")(
		"the first enabled mark loads the rusage reader and stamps cpu for it and later marks",
		async () => {
			process.env[OCCLUSION] = "1";
			process.env[TEST] = "1";
			bootMark("bridgeReady");
			bootMark("platformStarted");
			await new Promise((resolve) => setTimeout(resolve, 100));
			expect(bootCpuMarks().bridgeReady).toBeDefined();
			expect(bootCpuMarks().platformStarted).toBeDefined();
		},
	);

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
