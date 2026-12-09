import { describe, expect, test } from "bun:test";
import { measure } from "./startup-cpu-attribution.ts";
import { type CpuMark, makeRusageReader, type RusageSymbols } from "../../src/cli/perf/cpu-rusage.ts";
import {
	type ArmCpu,
	type CpuPair,
	segmentRows,
	summarizePairs,
	verdictLine,
} from "./startup-cpu-summary.ts";
import { MAX_LOAD_ENV, REFUSED_EXIT } from "./startup-budget-summary.ts";

/** A fake libproc table: timebase 125/3 (24 MHz, this machine) and one known rusage struct. */
function fakeSymbols(userTicks: bigint, sysTicks: bigint, rc = 0) {
	const seen: { pid?: number; flavor?: number } = {};
	const symbols: RusageSymbols = {
		mach_timebase_info: (buffer) => {
			const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
			view.setUint32(0, 125, true);
			view.setUint32(4, 3, true);
			return 0;
		},
		proc_pid_rusage: (pid, flavor, buffer) => {
			seen.pid = pid;
			seen.flavor = flavor;
			const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
			view.setBigUint64(16, userTicks, true);
			view.setBigUint64(24, sysTicks, true);
			return rc;
		},
	};
	return { symbols, seen };
}

const tickMark = (userMs: number, sysMs = 0): CpuMark => ({
	userTicks: 0,
	sysTicks: 0,
	userMs,
	sysMs,
});

const pair = (
	round: number,
	bareWall: number,
	bareCpu: number,
	appWall: number,
	appCpu: number,
): CpuPair => {
	const arm = (sampleMs: number, cpu: number): ArmCpu => ({
		sampleMs,
		paint: { userMs: cpu, sysMs: 0 },
	});
	return { round, bare: arm(bareWall, bareCpu), app: arm(appWall, appCpu) };
};

describe("makeRusageReader", () => {
	test("converts a known rusage_info_v4 struct through the mach timebase", () => {
		const { symbols, seen } = fakeSymbols(4_800_000n, 240_000n);
		const read = makeRusageReader(symbols)(4242);
		expect(seen).toEqual({ pid: 4242, flavor: 4 });
		expect(read?.userTicks).toBe(4_800_000);
		expect(read?.sysTicks).toBe(240_000);
		expect(read?.userMs).toBeCloseTo(200, 6);
		expect(read?.sysMs).toBeCloseTo(10, 6);
	});

	test("a failed read answers undefined, never stale buffer values", () => {
		const { symbols } = fakeSymbols(4_800_000n, 240_000n, -1);
		expect(makeRusageReader(symbols)(4242)).toBeUndefined();
	});
});

describe("segmentRows", () => {
	test("wall and CPU deltas per consecutive mark, wall only without rusage", () => {
		const rows = segmentRows({
			totalMs: 35,
			marks: { processStart: 0, a: 10, b: 30, c: 35 },
			cpuMarks: { a: tickMark(5), b: tickMark(20, 5) },
		});
		expect(rows).toEqual([
			{ name: "a", wallMs: 10, cpuMs: 5, ratio: 0.5 },
			{ name: "b", wallMs: 20, cpuMs: 20, ratio: 1 },
			{ name: "c", wallMs: 5, cpuMs: undefined, ratio: undefined },
		]);
	});

	test("a record with no cpuMarks carries wall only", () => {
		const rows = segmentRows({ totalMs: 30, marks: { processStart: 0, a: 30 } });
		expect(rows).toEqual([{ name: "a", wallMs: 30, cpuMs: undefined, ratio: undefined }]);
	});
});

describe("measure refusal", () => {
	test("over the load ceiling it refuses and launches nothing", async () => {
		let launches = 0;
		process.env[MAX_LOAD_ENV] = "0";
		try {
			const code = await measure(5, {
				preflight: async () => {},
				measureOnce: async () => {
					launches += 1;
					throw new Error("launch attempted on a refused run");
				},
			});
			expect(code).toBe(REFUSED_EXIT);
		} finally {
			delete process.env[MAX_LOAD_ENV];
		}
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

	test("a CPU difference covering the wall difference reads as CPU", () => {
		expect(verdictLine(summarizePairs([pair(0, 300, 100, 320, 130)]))).toContain(
			"verdict: CPU",
		);
	});

	test("a small CPU difference under a large wall one reads as wait", () => {
		expect(verdictLine(summarizePairs([pair(0, 300, 100, 420, 105)]))).toContain(
			"verdict: wait",
		);
	});

	test("a non-positive wall difference settles nothing", () => {
		expect(verdictLine(summarizePairs([pair(0, 320, 100, 300, 130)]))).toContain(
			"verdict: inconclusive",
		);
	});

	test("refuses an empty pair set", () => {
		expect(() => summarizePairs([])).toThrow(RangeError);
	});
});
