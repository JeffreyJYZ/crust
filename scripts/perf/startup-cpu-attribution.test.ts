import { describe, expect, test } from "bun:test";
import {
	type CpuPair,
	loadRefusal,
	measure,
	parseTimeL,
	runTimed,
	summarizePairs,
	verdictLine,
} from "./startup-cpu-attribution.ts";
import { MAX_LOAD, REFUSED_EXIT } from "./startup-budget-summary.ts";

/** Captured `/usr/bin/time -l` output for a 350 ms child, in the exact layout it prints. */
const SAMPLE = [
	"        0.35 real         0.12 user         0.04 sys",
	"          12345678  maximum resident set size",
	"                   0  average shared memory size",
	"                 212  page reclaims",
	"                   1  page faults",
].join("\n");

/** The same accounting after a child that failed: the summary line still prints. */
const FAILED_SAMPLE = "child exploded\n        0.42 real         0.10 user         0.05 sys\n";

const pair = (
	round: number,
	bareReal: number,
	bareCpu: number,
	appReal: number,
	appCpu: number,
): CpuPair => ({
	round,
	bare: { realMs: bareReal, userMs: bareCpu, sysMs: 0 },
	app: { realMs: appReal, userMs: appCpu, sysMs: 0 },
});

describe("parseTimeL", () => {
	test("reads real, user and sys in milliseconds from captured output", () => {
		expect(parseTimeL(SAMPLE)).toEqual({ realMs: 350, userMs: 120, sysMs: 40 });
	});

	test("parses the accounting of a child that exited non-zero", () => {
		expect(parseTimeL(FAILED_SAMPLE)).toEqual({ realMs: 420, userMs: 100, sysMs: 50 });
	});

	test("refuses output with no summary line", () => {
		expect(() => parseTimeL("nothing timed here\n")).toThrow(/time -l summary/);
	});
});

describe("runTimed", () => {
	test("wraps the command in time -l and keeps a non-zero exit beside its accounting", async () => {
		let seen: readonly string[] = [];
		const fake = async (cmd: string[]) => {
			seen = cmd;
			return { code: 7, stdout: "", stderr: FAILED_SAMPLE };
		};
		const { run, timed } = await runTimed(["somedriver", "measure"], fake);
		expect(seen.slice(0, 2)).toEqual(["/usr/bin/time", "-l"]);
		expect(seen.slice(2)).toEqual(["somedriver", "measure"]);
		expect(run.code).toBe(7);
		expect(timed).toEqual({ realMs: 420, userMs: 100, sysMs: 50 });
	});
});

describe("loadRefusal", () => {
	test("passes at and under the ceiling", () => {
		expect(loadRefusal(MAX_LOAD)).toBeUndefined();
		expect(loadRefusal(0.4)).toBeUndefined();
	});

	test("names the measured load, the ceiling and contaminated over it", () => {
		const line = loadRefusal(8.126, MAX_LOAD);
		expect(line).toContain("8.13");
		expect(line).toContain(String(MAX_LOAD));
		expect(line).toContain("contaminated");
		expect(line).not.toContain("\n");
	});
});

describe("measure refusal", () => {
	test("over the load ceiling it refuses and launches nothing", async () => {
		let launches = 0;
		const code = await measure(5, {
			preflight: async () => {},
			load: () => MAX_LOAD + 5,
			measureOnce: async () => {
				launches += 1;
				throw new Error("launch attempted on a refused run");
			},
		});
		expect(code).toBe(REFUSED_EXIT);
		expect(launches).toBe(0);
	});
});

describe("summarizePairs and verdictLine", () => {
	test("medians per arm and of the paired differences", () => {
		const summary = summarizePairs([
			pair(0, 300, 100, 320, 130),
			pair(1, 310, 110, 330, 140),
			pair(2, 290, 100, 340, 160),
		]);
		expect(summary.bareCpuMs).toBe(100);
		expect(summary.appCpuMs).toBe(140);
		expect(summary.cpuDiffMs).toBe(30);
		expect(summary.realDiffMs).toBe(20);
	});

	test("a CPU difference covering the real difference reads as CPU", () => {
		expect(verdictLine(summarizePairs([pair(0, 300, 100, 320, 130)]))).toContain(
			"verdict: CPU",
		);
	});

	test("a small CPU difference under a large real one reads as wait", () => {
		expect(verdictLine(summarizePairs([pair(0, 300, 100, 420, 105)]))).toContain(
			"verdict: wait",
		);
	});

	test("a non-positive real difference settles nothing", () => {
		expect(verdictLine(summarizePairs([pair(0, 320, 100, 300, 130)]))).toContain(
			"verdict: inconclusive",
		);
	});

	test("refuses an empty pair set", () => {
		expect(() => summarizePairs([])).toThrow(RangeError);
	});
});
